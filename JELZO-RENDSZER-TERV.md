# PiacPro telefonos jelzőrendszer

## Ami már éles volt
- Web-push kliens, service worker, `push_subscriptions`, `notification_outbox`.
- `notification-sender` Edge Function, 5 perces cron, tulajdonosi e-mail/push próba 2026-12-21-én PASS.
- Súlyos oldalhiba és termelői/vállalkozói kérelem tulajdonosi jelzése.

Ezért nem új rendszert építünk, hanem a meglévőt bővítjük. A mai „Script error” azért nem csipoghatott biztosan, mert a telefonos feliratkozás/hozzájárulás állapota nem volt látható egy helyen; ezt az admin kártya most megmutatja és teszteli.

## Új csomag
1. Minden oldalhiba első előfordulása jelez; azonos hiba óránként egyszer.
2. Üzenetről NEM a tulajdonos kap jelzést (Vörös pontosítása 2026-12-31): mindenki kap jelzést, ha írtak NEKI. Címzett a beszélgetés másik résztvevője, jelzésben feladó neve van, üzenettartalom nincs, kattintás a beszélgetést nyitja, üzenetsorozatból csak az első olvasatlan csipog. Bekapcsolás minden bejelentkezettnek az Értesítések oldalon látható kártyán, saját tesztjelzéssel (`src/components/MessageAlertCard.tsx`, `supabase/migrations/20261231100000_message_notifications_recipient.sql`).
3. Csipog új regisztrációra, hirdetésre, állásra, bejelentésre, hibajelentésre, visszajelzésre; sikertelen belépések óránként összevonva.
4. Admin → Oldalhibák fülön „Telefonjelzés tulajdonosnak” kártya: élő állapot, feliratkozások száma, bekapcsolás ezen a telefonon, tesztjelzés gomb, hibaok magyarul.
5. `owner_alerts` kapcsoló alapból bekapcsolva; push továbbra is csak hozzájárulással és élő feliratkozással.

Fájlok:
- `supabase/migrations/20261230231500_owner_phone_alerts.sql`
- `src/components/OwnerAlertCard.tsx`
- `src/pages/AdminPage.tsx` (kártya beillesztve)
- `scripts/test-owner-phone-alerts.mjs`

## Élesítés egy jóváhagyással
1. Migráció futtatása Supabase-ben (adatot nem töröl, újra futtatható).
2. Frontend push Vercelre.
3. Élő ellenőrzés: admin kártya állapota, tesztjelzés, zárolt képernyő, kattintás az Oldalhibák fülre.
4. Két tesztfiókkal üzenetváltás: a CÍMZETT telefonja csipog (feladó neve, tartalom nélkül), a tulajdonosé nem, ha nem ő a címzett; olvasatlan üzenetsorozatból csak az első csipog, olvasás után a következő újra jelez.
5. Teszt oldalhiba: egy jelzés, ismétlés összevonva.

## Vörös teendője iPhone-on (egyszer)
1. PiacPro megnyitása Safariban → Megosztás → Főképernyőhöz adás.
2. A kezdőképernyős PiacPro ikonból belépés.
3. Admin → Oldalhibák → „Jelzés bekapcsolása ezen a telefonon” → Engedélyezés.
4. „Tesztjelzés küldése”, telefon zárolása; legfeljebb 5 percen belül csipog.

Korlát: iPhone-on böngészőfülből nem működik a web-push, csak kezdőképernyőre tett PiacPróból. E-mail tartalék a meglévő digest szerint megy, nem azonnali; az azonnali csatorna a push.
