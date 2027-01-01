import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const checks = [
  ['AuthContext notifications count', read('src/contexts/AuthContext.tsx').includes("from('notifications')") && read('src/contexts/AuthContext.tsx').includes('notificationUnreadCount')],
  ['AuthContext realtime notifications', read('src/contexts/AuthContext.tsx').includes("table: 'notifications'")],
  ['Layout bell badge', read('src/components/Layout.tsx').includes('notificationUnreadCount > 9')],
  ['Floating bell badge', read('src/components/NotificationsPanel.tsx').includes('notificationUnreadCount > 9')],
  ['Test button always in card', read('src/components/MessageAlertCard.tsx').includes('Teszt értesítés küldése') && read('src/components/MessageAlertCard.tsx').includes("rpc('send_my_message_test_alert')")],
  ['Push status text', read('src/components/MessageAlertCard.tsx').includes('Push állapota ezen az eszközön')],
  ['Settings card', read('src/pages/SettingsPage.tsx').includes('<MessageAlertCard/>')],
  ['Notifications page rows + mark read', read('src/pages/NotificationsPage.tsx').includes("from('notifications')") && read('src/pages/NotificationsPage.tsx').includes('is_read: true')],
];
let fail = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) fail += 1; }
process.exit(fail ? 1 : 0);
