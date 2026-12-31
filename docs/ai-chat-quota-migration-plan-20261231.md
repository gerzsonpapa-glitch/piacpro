# PiacAI chat kvóta — migráció-terv (2026-12-31, jóváhagyásra)

## Miért nincs egyszerűen bekötve a meglévő `claim_ai_quota`?

A meglévő RPC (`20261221170000_ai_quota_uuid_usage_id_fix.sql`) egyetlen
közös poolból számol: `ai_usage` sorok `kind = 'quota'` értékkel, gördülő
7 napra. Ugyanezt a poolt használja az `ai-listing-assistant` rang szerinti
heti kerete (Újonc: 1 ingyen próba külön `kind = 'trial'` sorral, Aktív:
heti 1, Megbízható: heti 10, Profi/Kiemelt: heti 30, owner/admin: korlátlan).

Ha a `piac-ai-chat` ugyanezt hívná:

- minden chatüzenet a hirdetéssegítő heti keretét fogyasztaná (pl. Aktív
  tagnál 1 chat = elfogyott a heti AI hirdetéskitöltés), és fordítva;
- a chat jelenleg csak `ai_access` / admin / super_admin fióknak érhető el
  (`requireUser(req, 999999)`), rangkeretük sokszor 0–1, tehát a chat
  gyakorlatilag használhatatlanná válna, vagy mesterségesen nagy
  `p_quota` kellene, ami viszont a hirdetéskeretet is feloldaná.

Ez termékdöntés, nem technikai bekötés, ezért külön pool kell.

## Javasolt migráció (külön jóváhagyással, élesben nem futott)

Új fájl, pl. `supabase/migrations/<dátum>_ai_chat_quota.sql`, idempotens,
adatot nem töröl, meglévő policy-t nem töröl:

1. `ai_usage.kind` check bővítése: `('quota', 'trial', 'chat')`.
   A meglévő check constraint neve élő sémában ellenőrizendő futtatás előtt
   (a 20261221170000 migráció inline checket hozott létre, neve
   `ai_usage_kind_check` várható, de élő audit kell).
2. Új RPC `claim_ai_chat_quota(p_user_id uuid, p_quota integer)`:
   a `claim_ai_quota` mintájára advisory lockkal
   (`hashtext('ai_usage_chat:' || p_user_id::text)`), gördülő 7 napos
   ablakban csak `kind = 'chat'` sorokat számol, atomian foglal.
   Csak `service_role` hívhatja (`revoke ... from public, anon,
   authenticated` + `grant execute ... to service_role`).
3. Refund: a meglévő `refund_ai_quota(usage_id, user_id)` kind-függetlenül
   törli a saját friss sort, ezért chathez is használható változtatás nélkül.
4. Index: meglévő `ai_usage_user_created_idx (user_id, created_at desc)`
   elég; külön részleges index csak nagy forgalomnál kell.

## Edge Function bekötés (`supabase/functions/piac-ai-chat/index.ts`)

- `requireUser` adja vissza a `userId`-t és azt, hogy owner/admin-e
  (korlátlan, mint a hirdetéssegítőnél), illetve a profilt.
- Kvótaérték envből, pl. `OPENAI_CHAT_WEEKLY_QUOTA` (alapérték döntés
  kérdése, javaslat: heti 50 üzenet `ai_access` fióknak).
- Foglalás az OpenAI-hívás előtt, refund minden hibás ágon (hiányzó kulcs,
  érvénytelen kérés, OpenAI hiba, üres válasz), az
  `ai-listing-assistant` meglévő mintája szerint.
- Kvóta kimerülésnél 429 magyar üzenettel, keret és felhasznált darabszám
  visszaadásával.
- A jelenlegi percenkénti 20 kéréses, memóriában tartott limit marad
  burst-védelemnek (instance-onként értendő, nem kemény korlát).

## Döntés kell jóváhagyáskor

1. Heti chatkeret darabszáma (javaslat: 50), és hogy owner/admin korlátlan-e.
2. Marad-e a chat csak `ai_access` fióknak, vagy rangtól/fiókkortól is
   elérhető legyen (ez a `requireUser(req, 999999)` kapu feloldása).
3. A modellváltás secretjei (`OPENAI_MODEL_FAST`, `OPENAI_MODEL_STRONG`)
   beállítása a Supabase Secretsben a 2027-01-14-i modellmegszűnés előtt,
   és élő próbahívás mindkét funkcióra.
