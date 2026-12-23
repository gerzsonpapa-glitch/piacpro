# PiacPro mobil végső teszt — előkészítés (2026-12-23)

Cél: élő mobil ellenőrzés két fiókkal, valós felhasználói adat módosítása nélkül.
Minden teszt tartalom jelölése: `TESZT-E2E`, a teszt végén törölni/lezárni, a teszt
fiókokat visszaállítani. Valós felhasználónak nem üzenünk, nem jelentünk, nem
rendelünk, nem licitálunk, nem értékelünk.

Fiókok: A = tulajdonos/admin (PC), B = sima teszt felhasználó (telefon, mobil nézet).
Vendég = kijelentkezett telefon.

## Cellák (PASS / FAIL / nincs tesztelve — hibát mindig leírni)

| # | Ki | Lépés | Várt |
|---|----|-------|------|
| 1 | Vendég | Főoldal mobilon | Nincs felső szekciónavigáció, alsó dokk látszik, első hirdetés feljebb |
| 2 | Vendég | Keresés: `kanape` | Kanapé találat, javaslat nem számít találatnak |
| 3 | Vendég | Legújabb rendezés | Feladási idő szerint, legfrissebb elöl |
| 4 | Vendég | Térkép gomb | Alapból zárva, gomb nyitja, település-jelölők |
| 5 | B | Belépés e-maillel cél nélkül | Főoldalra érkezik |
| 6 | B | Belépés Google-lal (kész profil) | Főoldalra érkezik, nem onboardingra |
| 7 | B | Hirdetéskártya hosszan nyomva / új lap | Valódi link, új lapon nyílik |
| 8 | B | TESZT-E2E hirdetés feladása | Megjelenik, kép, ár, település helyes |
| 9 | A | Admin: TESZT-E2E moderálás | Jóváhagyás után jelvény csökken |
| 10 | B→A | Üzenet TESZT-E2E hirdetésre | A megkapja, válasz visszaérkezik, olvasott jelzés |
| 11 | B | Árfigyelés / kedvenc | Be- és kikapcsol, értesítés nem megy valós usernek |
| 12 | A | Admin Láttam: mai regisztráció | Jelvény tételenként csökken |
| 13 | A | Admin Láttam: regisztrációs hiba | Jelvény tételenként csökken |
| 14 | A | Visszajelzés „Láttam” | Jelvény csökken, tétel megmarad |
| 15 | A | Oldalhiba „Elintézve” | Nyitott szám csökken, sor megmarad |
| 16 | B | Állások mobilon | 12 főcsoport, alkategória nyílik |
| 17 | Vendég | Vállalkozások | Kategória-magyarázat látszik |
| 18 | B | Kijelentkezés, vendég nézet | Nincs admin gomb, nincs személyes adat |

## Lezárás
- TESZT-E2E tartalom törölve/lezárva, teszt fiókok visszaállítva.
- Jelentés cellánként: mit kattintottunk ténylegesen, PASS/FAIL, minden hiba leírva.
- Amit nem tudtunk élőben kipróbálni, az „nincs tesztelve”, nem PASS.
