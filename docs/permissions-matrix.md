# PiacPro jogosultság-mátrix (2026-12-19)

Forrás: `supabase/migrations/20261219300000_permissions_matrix.sql`.
A termelői jogvisszavonás/törlés részletes RPC-je a külön termelői
migrációban van; ennek a mátrixnak az admin policy-jai azzal együtt érvényesek.
A privát üzenet, önéletrajz, értesítés, push-előfizetés, piszkozat és
kedvenc nem admin-olvasható: a tulajdonos sem kap hozzájuk általános
olvasási jogot, csak a bejelentés és a moderálási napló látszik.

| Terület | Tulajdonos | Admin | Moderátor | Felhasználó | Termelő | Vállalkozás |
|---|---|---|---|---|---|---|
| Szerepkör adás/elvonás | igen, tulajdonos nem módosítható | nem | nem | nem | nem | nem |
| Felhasználó tiltás/feloldás, verified, AI-jog | igen, tulajdonos nem tiltható | igen, tulajdonos nem tiltható | nem | nem | nem | nem |
| Hirdetés/közösségi poszt | minden admin művelet | minden admin művelet | pending olvasás, jóváhagyás/elutasítás, sürgősség | saját létrehozás/szerkesztés/zárás | felhasználóként saját | felhasználóként saját |
| Aukció | leállítás/törlés, nyertes admin RPC | ugyanaz | nyilvános olvasás | saját aukció, licit RPC | felhasználóként | felhasználóként |
| Állás/álláskereső | minden admin művelet | minden admin művelet | moderálás, nem törlés | saját, jelentkezés/CV chatben | felhasználóként | felhasználóként |
| Termelői kérelem/jog/profil/termék | döntés, visszavonás, törlés | döntés, visszavonás, törlés | nem | kérelem | csak saját jóváhagyott profil/termék/rendelés | nem, külön jog kell |
| Vállalkozói kérelem/jog/profil | döntés, visszavonás, törlés | döntés, visszavonás, törlés | nem | kérelem | nem, külön jog kell | csak saját jóváhagyott profil |
| Bejelentés | olvasás, állapot, törlés, tiltás | ugyanaz | olvasás, állapot | saját bejelentés | felhasználóként | felhasználóként |
| Hibajelentés | olvasás, állapot, törlés | ugyanaz | olvasás, állapot | küldés | felhasználóként | felhasználóként |
| Visszajelzés/ötlet | olvasás, állapot, összevonás, törlés | ugyanaz | nem | küldés, nyilvános ötlet szavazás | felhasználóként | felhasználóként |
| Oldalhiba/regisztrációs hiba | teljes részlet, e-mail is | teljes részlet, e-mail is | részlet, teljes e-mail nélkül | nem | nem | nem |
| Moderátor napló | olvasás | olvasás | nem | nem | nem | nem |
| Kategória/oldalbeállítás/site-assets | írás/törlés | írás/törlés | nem | olvasás | olvasás | olvasás |
| Nyilvános képek/videók | minden törlés/frissítés | minden törlés/frissítés | nem | saját mappa | saját mappa | saját mappa |
| Üzenet/CV | csak résztvevőként | csak résztvevőként | csak résztvevőként | csak résztvevőként, kép engedéllyel, CV csak álláschatben | résztvevőként | résztvevőként |

## Auditált gyökérokok

1. A moderátor `FOR ALL` policy törlést is adott állásra, álláskeresőre,
   bejelentésre és hibajelentésre, miközben a felület csak moderálást ígért.
2. A moderátor állásmoderáló RPC és trigger csak `is_admin()`-t engedett,
   ezért moderátorként a jóváhagyás elhasalt.
3. Több admin közvetlen update/delete művelethez policy volt, de tábla- vagy
   oszlopszintű `UPDATE/DELETE` grant nem volt egységesen biztosítva.
4. `admin_stats` és `admin_set_banned` csak kézi SQL-ben szerepelt, nem
   migrációban; friss adatbázison hiányozhatott.
5. A profil `role/is_banned` oszlopai szándékosan nem közvetlenül olvashatók;
   ezeket csak `admin_list_profiles()` adhatja. Közvetlen selectjük hibát ad,
   ezért nem szabad őket granttal nyilvánossá tenni.
6. A vállalkozói értékelés `FOR ALL ... WITH CHECK reviewer_id=auth.uid()`
   policy-ja admin frissítést is blokkolt; külön own/admin policy kell.
7. Storage-ban a nyilvános bucketeknél nem volt egységes admin törlési jog;
   a privát `message-cvs` bucketet ez nem érinti.
