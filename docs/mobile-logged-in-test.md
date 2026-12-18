# PiacPro — mobil bejelentkezett teszt (előkészítés)

Belső ellenőrző lista, nem nyilvános oldal. Cél: valódi ~390 px széles
mobilnézetben, két tesztfiókkal végigmenni a fő folyamatokon, mielőtt
az oldal 100%-osnak mondható. Jelszót ebbe a fájlba és csevegésbe
sosem írunk; tesztfiók jelszava csak a biztonságos felületen adható meg.

## Előkészítés

- [ ] Eszköz/viewport: valódi telefon vagy 390×844 nézet; külön kör
      360 px szélességen is (kisebb Android).
- [ ] Tesztfiók A és B: külön e-mail, legalább 10 karakteres jelszó,
      e-mail-megerősítés végigvive. A két fiók egyszerre két eszközön
      vagy két böngészőprofilban legyen bejelentkezve.
- [ ] Tesztadatok névben jelölve („TESZT … – törölhető”), valódi
      felhasználónak üzenetet nem küldünk, valódi pénzt nem mozgatunk.
- [ ] Minden lépésnél: képernyőkép hibánál, pontos hibaüzenet,
      vízszintes görgetés, szövegátfedés, lebegő gombok takarása.

## Folyamatok (A = eladó, B = vevő)

1. Regisztráció, bejelentkezés, kijelentkezés, jelszó-visszaállítás.
2. A: hirdetés feladása képpel (kézi + AI kitöltés), szerkesztés,
   eladottnak jelölés, törlés. Kategória/megye/település töltődik-e.
3. B: keresés, távolságkeresés/térkép, kedvenc, mentett keresés,
   árfigyelés, értesítési beállítások (e-mail/push őszinte állapota).
4. B → A üzenet, A válasz, olvasatlan jelzés megjelenése és eltűnése
   olvasás után; chatpanel mobilon nem takarja a fejlécet/menüt.
5. Aukció létrehozása (A), licit (B), saját licit tiltása.
6. Álláshirdetés és munkakereső feladása, moderációs állapot.
7. Termelői kérelem → jóváhagyás → profil létrehozása külön lépésként;
   vállalkozói profil létrehozása/szerkesztése.
8. Közösségi típusok: ingyenes, csere, segítség, talált/elveszett,
   esemény, keresek.
9. Profil: település láthatósági kapcsoló, rang, adatletöltés,
   fióktörlés csak külön jóváhagyással, tesztfiókon.
10. Admin (csak jogosult fiókkal): hibasáv nélkül tölt, számlálók
    egyeznek a nyilvános oldalakkal; vendég és B fiók nem éri el.
11. Fejléc/alsó menü/lebegő gombok: minden gomb 44 px körüli
    érintőfelület, semmi nem fed szöveget görgetés közben.
12. Hibautak: üres mezők, hosszú szöveg, különleges karakterek,
    dupla koppintás beküldéskor, vissza gomb, frissítés,
    közvetlen URL, lejárt munkamenet.

## Lezárás

- [ ] Minden TESZT tartalom törölve, számlálók visszaálltak.
- [ ] Eredmény jelentésben: mi ment, mi nem, pontos hibaüzenettel;
      „helyben tesztelt” nem számít élő eredménynek.
- [ ] Százalék csak ezután, őszintén korrigálva.
