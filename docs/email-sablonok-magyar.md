# PiacPro magyar auth e-mail sablonok

Állapot: sablonok elkészítve a kódban, élesítéshez Supabase-felületi beillesztés és Vörös jóváhagyása kell. A repóba pusholás önmagában **nem** változtatja meg a küldött leveleket: a hosztolt Supabase-projekt sablonjait a Dashboardon kell frissíteni.

## Sablonok és tárgyak

| Supabase sablon | Fájl | Tárgy (Subject) |
|---|---|---|
| Confirm signup | `supabase/templates/confirmation.html` | `Erősítsd meg a PiacPro-fiókodat` |
| Reset password | `supabase/templates/recovery.html` | `Állítsd vissza a PiacPro-jelszavadat` |

Mindkét levél magyar, PiacPro névvel és logóval, elefántcsont/grafit/bordó megjelenéssel készül. A gomb és a tartalék link is a Supabase által generált `{{ .ConfirmationURL }}` értéket használja; ezt a változót nem szabad átírni vagy kihagyni.

## Feladó ellenőrzése

Supabase Dashboard → **Authentication → Emails → SMTP Settings**:

- Sender name: `PiacPro`
- Sender email: `ertesites@piacpro.hu`
- Host: `smtp.resend.com`
- Port: `465`
- Username: `resend`
- Password: a meglévő Resend API-kulcs (értéke nem kerülhet chatbe, kódba vagy ebbe a dokumentumba)

Ha a feladó neve nem `PiacPro`, csak azt javítsd, a működő SMTP-beállításokat ne írd át találomra. Ha a sablonszerkesztő zárolt, először azt ellenőrizd, hogy az egyéni SMTP (Resend) valóban aktív-e.

## Beillesztés lépései (jóváhagyás után, élő böngészőben)

1. Nyisd meg a PiacPro Supabase-projektet: **Authentication → Emails → Templates**.
2. Mentsd el a jelenlegi **Confirm signup** és **Reset password** tárgyát és HTML-törzsét visszaállítási célra (például külön szövegfájlba, nem a repóba).
3. **Confirm signup**: állítsd be a tárgyat erre: `Erősítsd meg a PiacPro-fiókodat`, majd a Message body (HTML) mező teljes tartalmát cseréld a `supabase/templates/confirmation.html` fájl tartalmára. Mentsd el.
4. **Reset password**: állítsd be a tárgyat erre: `Állítsd vissza a PiacPro-jelszavadat`, majd a Message body (HTML) mező teljes tartalmát cseréld a `supabase/templates/recovery.html` fájl tartalmára. Mentsd el.
5. Ellenőrizd mindkét mentett sablonban, hogy a gomb linkje továbbra is `{{ .ConfirmationURL }}`.
6. **Authentication → URL Configuration** alatt ellenőrizd, hogy a Site URL `https://piacpro.hu`, és az engedélyezett átirányítások között szerepel a jelszó-visszaállító oldal (`https://piacpro.hu/reset-password`, és ha a www változat is használatban van, annak megfelelője). Meglévő, működő átirányítást ne törölj.
7. Ne hozz létre részleges `supabase/config.toml` fájlt csak a sablonok miatt: a projektben jelenleg nincs ilyen fájl, és a migrációs automatizálás külön, későbbre halasztott feladat. A hosztolt projektben a Dashboardon beillesztett sablon az irányadó.

## Élő teszt élesítés után

Csak tesztfiókkal, valódi felhasználó adatainak módosítása nélkül:

1. Regisztráció teszt e-mail-címmel: feladó `PiacPro <ertesites@piacpro.hu>`, tárgy `Erősítsd meg a PiacPro-fiókodat`, magyar szöveg, gomb és tartalék link működik, megerősítés után onboarding következik.
2. Elfelejtett jelszó ugyanarra a tesztfiókra: tárgy `Állítsd vissza a PiacPro-jelszavadat`, magyar szöveg, gomb a jelszó-beállító oldalra visz, új jelszó menthető, utána bejelentkezés működik.
3. Ugyanaz a visszaállító link másodszor már nem használható; lejárt linknél érthető magyar hiba és új link kérése működik.
4. Levél mobilon és asztali levelezőben is olvasható, gomb érinthető, link nem törik szét.
5. Spam/Promóciók mappa és Resend küldési napló ellenőrzése, ha a levél nem érkezik meg.

## Visszaállítás

Ha bármelyik levél hibásan jelenik meg vagy a link nem működik, a Dashboardon illeszd vissza a 2. lépésben elmentett régi tárgyat és HTML-törzset, majd ismételd meg a tesztfiókos ellenőrzést. A kódban lévő sablonfájlok ilyenkor javítandók, nem élesítendők újra változtatás nélkül.
