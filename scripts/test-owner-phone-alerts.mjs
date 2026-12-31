import {readFileSync} from 'node:fs';
const mig=readFileSync('supabase/migrations/20261230231500_owner_phone_alerts.sql','utf8');
const card=readFileSync('src/components/OwnerAlertCard.tsx','utf8');
const admin=readFileSync('src/pages/AdminPage.tsx','utf8');
for(const need of ['notify_owner_on_site_error','notify_owner_on_event','owner_alert_status','send_owner_test_alert','owner_alerts']) if(!mig.includes(need)) throw new Error('missing '+need);
if(mig.includes("v->>'content'")) throw new Error('message content leaked');
if(mig.includes('Üzenetváltás a PiacPrón')) throw new Error('owner alerted on others messages');
if(!card.includes('Tesztjelzés küldése')||!admin.includes('<OwnerAlertCard />')) throw new Error('UI missing');
console.log('owner phone alerts PASS');
