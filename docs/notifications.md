# PiacPro — e-mail és push értesítések (terv + beállítás)

Utolsó frissítés: 2026-12-18. Belső dokumentum, nem nyilvános oldal.
Állapot: **előkészítve, nem éles.** E-mailt és push értesítést jelenleg
nem küldünk; a felületen ez így is szerepel („Előkészítés: e-mailt még
nem küldünk"). A `[KITÖLTENDŐ]` / `[MEGERŐSÍTENDŐ]` pontok Vörös
döntését igénylik.

## 1. Mi van meg ma

| Elem | Állapot |
|---|---|
| `saved_searches`, `price_alerts` táblák | Migráció kész (`20261217170000_community_expansions.sql`), kliens localStorage + best-effort szinkron. Csak alkalmazáson belüli jelzés van. |
| `notification_preferences` | Megvan: kategóriák (`saved_search`, `price_drop`, `messages`, `community`) + `email_digest` (`off`/`daily`/`weekly`, alap: `off`). Kliens: localStorage + upsert (`NotificationsPanel`, `ProfileOverview`). |
| Alkalmazáson belüli értesítés | `NotificationContext`: Supabase Realtime (üzenet, közösségi hirdetés) → toast, amíg az oldal nyitva van. |
| Outbox + push-feliratkozás + hozzájárulás-bélyeg | Migráció: `20261217200000_notification_outbox_push.sql` — **lefutott 2026-12-17-én**, táblák/RLS/trigger ellenőrizve. |
| Küldő | Új Edge Function váz: `supabase/functions/notification-sender/` — **nincs telepítve/beállítva**. Env nélkül, helykitöltő/hibás env értékkel vagy a nem valós support címmel biztonságosan no-op: sort sem foglal le. |
| Service worker / böngésző-push kliens | **Előkészítve, alapból kikapcsolva:** `public/sw.js` (csak push, cache/fetch-kezelő nélkül) + `src/lib/pushClient.ts`. Regisztráció és engedélykérés csak felhasználói kattintásra, `VITE_VAPID_PUBLIC_KEY` nélkül be sem kapcsolható; a felület őszintén „előkészítés” állapotot mutat. |
| Esemény → outbox illesztés (digest job) | **Nincs.** Senki nem állít még sorba értesítést; lásd 5. pont. |

## 2. Architektúra

```
esemény (mentett keresés találat / áresés / üzenet)
  → enqueue_notification() RPC   [hozzájárulás + kategória ellenőrzés, dedupe]
  → notification_outbox          [pending → sending → sent/skipped/failed]
  → cron (percenként/óránként)   [x-notification-cron-secret fejléc]
  → notification-sender Edge Function
      → claim_notification_outbox()  [SKIP LOCKED, csak konfigurált csatorna]
      → hozzájárulás újraellenőrzése küldéskor
      → e-mail: Resend HTTP API (Idempotency-Key = outbox id)
      → push: VAPID + RFC 8291 aes128gcm, eszközönként; 404/410 → revoke
  → státusz visszaírása, hiba esetén backoff (5·2^n perc, max 5 próba)
```

Elvek:

- **Hozzájárulás nélkül nincs küldés.** E-mail csak `email_digest <> 'off'`
  és rögzített `email_consent_at` esetén; push csak `push_enabled` +
  `push_consent_at` + élő feliratkozás esetén. Az időbélyeget DB-trigger
  bélyegzi bekapcsoláskor (a kliens nem hamisíthatja), kikapcsoláskor
  törli. Sorba állításkor **és** küldéskor is ellenőrzünk, mert közben
  a felhasználó kikapcsolhatta.
- **Címzett e-mail nem tárolódik** az outboxban; a küldő az auth admin
  API-ról kéri le küldéskor. Fióktörléskor az outbox-sorok is törlődnek
  (cascade).
- **Csak belső link** kerülhet értesítésbe (`url_path` check constraint:
  `/`-ral kezdődik, `//` tiltott) — phishing-védelem.
- **Dedupe:** `dedupe_key` egyedi `(user_id, channel, dedupe_key)`-re,
  pl. `price_drop:<alert_id>:<listing_id>:<új_ár>`,
  `saved_search:<search_id>:<listing_id>`,
  `digest:<user_id>:<dátum>`.
- **Be nem állított csatorna sorai nem vesznek el:** a claim csak a
  konfigurált csatornákat foglalja le; a többi `pending` marad.
- Az outboxot csak `service_role` írja; a felhasználó a saját sorait
  olvashatja (átláthatóság / adatexport), módosítani nem tudja.

## 3. Env / titkok (érték sosem kerül kódba vagy ebbe a fájlba)

Supabase → Edge Functions → Secrets:

| Változó | Mire | Megjegyzés |
|---|---|---|
| `NOTIFICATION_CRON_SECRET` | A küldő hívásának hitelesítése | Legalább 16 karakteres, hosszú véletlen érték; hiányában, helykitöltő vagy rövid értékkel a függvény 503-mal no-op. Ugyanez kell a cron hívásba is. |
| `RESEND_API_KEY` | E-mail küldés (Resend) | [KITÖLTENDŐ: Resend fiók létrehozása] |
| `NOTIFICATION_FROM_EMAIL` | Feladó `Név <cím>` vagy sima cím formátumban | [KITÖLTENDŐ: ellenőrzött küldő cím]. Csak **ellenőrzött küldő domainről** működik (lásd 4. pont). A nem valós `support@piacpro.hu` címet a kód elutasítja, amíg a postafiók igazoltan létre nem jön. |
| `NOTIFICATION_REPLY_TO` | Válaszcím (opcionális) | Csak valós, olvasott postafiók lehet; addig üres. A nem valós support címet a kód itt is elutasítja. |
| `VAPID_PUBLIC_KEY` | Web-push nyilvános kulcs | base64url, 65 bájtos nyers P-256 pont. Ezt a kliens is megkapja (nem titok). |
| `VAPID_PRIVATE_KEY` | Web-push privát kulcs | base64url, 32 bájtos skalár. Titok; elvesztésekor minden feliratkozás érvénytelen lesz, ezért menteni kell biztonságos helyre. |
| `VAPID_SUBJECT` | `mailto:...` vagy `https://...` | A push szolgáltatók kapcsolattartója; valós cím kell [KITÖLTENDŐ]. A nem valós support cím `mailto:`-ként sem használható. |
| `SITE_URL` | Linkek alapja | Opcionális, alap: `https://piacpro.hu`. Ha be van állítva, érvényes `https://` URL kell legyen, különben a küldő no-op. |

`SUPABASE_URL` és `SUPABASE_SERVICE_ROLE_KEY` automatikusan elérhető az
Edge Functionben.

A küldő minden híváskor, **sorfoglalás előtt** ellenőrzi a konfigurációt:
hiányzó, `[KITÖLTENDŐ]`/`[MEGERŐSÍTENDŐ]`/TODO helykitöltő, formailag hibás
(pl. nem 65/32 bájtos VAPID kulcs, nem `https://` `SITE_URL`) vagy a nem
valós support címet használó érték esetén az érintett csatorna nem indul
el, a sorai `pending` állapotban maradnak, és a válasz csak a
hiányzó/hibás változók **nevét** tartalmazza (`missing` / `invalid`),
értéket soha. Így egy félkész beállítás nem éget el próbálkozásokat és
nem küld ki semmit.

VAPID kulcspár generálása (egyszer, helyben; a privát kulcs csak a
Supabase Secretsbe és Vörös biztonságos mentésébe kerül):

```bash
npx web-push generate-vapid-keys   # vagy bármely P-256 kulcsgenerátor
```

### SMTP alternatíva

Deno-ban nincs beépített SMTP kliens, ezért az első éles út a Resend
HTTP API. Ha Vörös inkább SMTP-szolgáltatót választ (pl. a tárhely
postafiókja), ahhoz tesztelt SMTP-könyvtárat kell a függvénybe kötni —
SMTP env önmagában **nem** küld, ezt a kód nem is ígéri. A Supabase Auth
saját SMTP-beállítása (regisztrációs/jelszó e-mailek) ettől független;
annak küldője továbbra is [MEGERŐSÍTENDŐ] az Adatvédelemben.

## 4. E-mail élesítés lépései (Vörös + jóváhagyott kör)

1. [ ] Küldő szolgáltató választása (javaslat: Resend ingyenes csomag,
       amíg a mennyiség kicsi) és fiók létrehozása.
2. [ ] Küldő domain ellenőrzése: SPF + DKIM DNS-rekordok a Rackhostnál,
       DMARC rekord (`p=none` kezdésnek, később szigorítható).
       Aldomain javasolt (pl. `mail.piacpro.hu`), hogy a fő domain
       hírneve ne sérüljön.
3. [ ] Feladó cím eldöntése. **A `support@piacpro.hu` jelenleg nem valós
       postafiók** — feladóként/válaszcímként csak akkor szerepelhet, ha
       létrejött és valaki olvassa (operations.md 9. pont); a küldő kódja
       addig el is utasítja ezt a címet, és a védelmet csak a postafiók
       igazolásával egy körben szabad feloldani. Addig a feladó egyirányú
       cím, válaszcím nélkül, a levélben profil-linkkel a kikapcsoláshoz.
4. [ ] Titkok beállítása Supabase Secretsben (3. pont táblázata).
5. [ ] Migráció futtatása jóváhagyással, friss mentés után.
6. [ ] Edge Function telepítése, tesztküldés saját címre egy kézzel
       sorba állított `system` értesítéssel; spam-mappa és
       SPF/DKIM/DMARC fejléc ellenőrzése.
7. [ ] Cron beállítása (lásd 6. pont).
8. [ ] Adatvédelem frissítése: e-mail/push szolgáltató mint adatfeldolgozó
       nevesítése, a „jelenleg nem küldünk" mondat cseréje — **a küldés
       indulása előtt**, nem utána.
9. [ ] Felület szövegeinek frissítése („Előkészítés: e-mailt még nem
       küldünk" → valós leírás), leiratkozás egy kattintással:
       `List-Unsubscribe` fejléc csak akkor, ha van működő
       leiratkoztató végpont; addig a levél láblécében profil-link van.

## 5. Mi hiányzik még a teljes működéshez (külön körök)

- **Digest/illesztő job:** ami a `saved_searches`/`price_alerts` alapján
  új találatot/áresést észlel, és `enqueue_notification`-nal sorba állít
  (napi/heti összefoglalóhoz `scheduled_for`-ral és digest-dedupe-kulccsal).
  Enélkül az outbox üres marad — ez szándékos: előbb a küldési út legyen
  biztonságos, utána jöjjön, ami megtölti. Illesztésnél figyelni:
  saját hirdetésről ne menjen értesítés, mennyiségi korlát
  felhasználónként, `last_notified_at` frissítése.
- **Push élesítés:** VAPID kulcspár generálása, privát kulcs Supabase
  Secretsbe, nyilvános kulcs `VITE_VAPID_PUBLIC_KEY` envbe, küldő
  telepítése és tesztküldés saját eszközre. A kliensoldal kész
  (kattintásra engedély, feliratkozás mentése, `push_enabled`),
  iOS-en csak telepített PWA-ból működik.
- **Leiratkozó végpont** e-mailhez (aláírt token, bejelentkezés nélkül).
- **Takarítás:** `sent`/`skipped` outbox-sorok törlése pl. 90 nap után;
  visszavont push-feliratkozások törlése. [KITÖLTENDŐ: megőrzési idő az
  Adatvédelemmel összhangban]

## 6. Cron / ütemezés

A küldőt percenként–óránként kell hívni POST-tal, a
`x-notification-cron-secret` fejléccel. Opciók [MEGERŐSÍTENDŐ, melyik
fér bele a csomagba]:

- Supabase `pg_cron` + `pg_net` (ha a csomag engedi): a titok a
  Vaultban, nem SQL-fájlban.
- Külső ütemező (pl. GitHub Actions schedule, cron-job.org): a titok
  ottani secretben. Figyelem: ingyenes ütemezők pontatlanok lehetnek,
  digesthez ez elfogadható.

A hívás idempotens: párhuzamos futások `SKIP LOCKED` miatt nem küldenek
kétszer, a Resend `Idempotency-Key` a második védvonal.

## 7. Költség és limitek

- Resend ingyenes csomag nagyságrendje: [MEGERŐSÍTENDŐ élesítéskor a
  szolgáltató oldalán]. A digest-jelleg miatt a mennyiség a felhasználók
  számával arányos; felhasználónkénti napi korlát az illesztő jobba kell.
- Push küldése ingyenes (böngészőgyártók szolgáltatása), korlát a
  visszaélés elleni rate-limit; a küldő futásonként max. 50 sort vesz fel.
- Bounce/panasz figyelése: Resend dashboard; tartósan hibázó címre a
  küldő 5 próba után `failed` státuszt hagy — ezeket hetente átnézni
  (operations.md heti ellenőrzésébe felveendő élesítéskor).
