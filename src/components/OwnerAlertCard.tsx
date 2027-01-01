import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { enablePush, hasDevicePushSubscription, pushReadiness } from '../lib/pushClient';
import { useAuth } from '../contexts/AuthContext';

type Status = { owner_alerts?: boolean; push_enabled?: boolean; push_consent?: boolean; subscriptions?: number; email_digest?: string };

/** Hiányzó RPC/migráció jele (nem sima betöltési hiba). */
function isMissingMigration(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  return text.includes('pgrst202') || text.includes('42883') || text.includes('42p01')
    || text.includes('could not find the function') || text.includes('does not exist');
}

export default function OwnerAlertCard() {
  const { user } = useAuth();
  const [status, setStatus] = useState<Status | null>(null);
  const [device, setDevice] = useState(false);
  const [msg, setMsg] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      const [{ data, error }, subscribed] = await Promise.all([
        supabase.rpc('owner_alert_status'),
        hasDevicePushSubscription(),
      ]);
      setDevice(subscribed);
      if (error) {
        setStatus(null);
        setRefreshError(isMissingMigration(error)
          ? 'A jelzőrendszer még nincs élesítve: hiányzik a hozzá tartozó migráció, ezért az állapot nem kérdezhető le.'
          : 'A jelzés állapota most nem tölthető be. Próbáld újra kicsit később.');
        return;
      }
      setStatus((data as Status) ?? null);
      setRefreshError('');
    } catch {
      setRefreshError('A jelzés állapota most nem tölthető be. Próbáld újra kicsit később.');
    }
  }
  useEffect(() => { void refresh(); }, []);

  async function enable() {
    if (!user || busy) return;
    setBusy(true);
    try {
      const result = await enablePush(user.id);
      setMsg(result.message);
      await refresh();
    } catch {
      setMsg('A jelzés bekapcsolása nem sikerült. Próbáld újra kicsit később.');
    } finally {
      setBusy(false);
    }
  }
  async function test() {
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('send_owner_test_alert');
      if (error) {
        setMsg(isMissingMigration(error)
          ? 'A teszt nem indult el: a jelzőrendszer migrációját még élesíteni kell.'
          : `A tesztjelzés most nem küldhető el. Próbáld újra kicsit később. (Hibakód: ${error.code ?? 'ismeretlen'}${error.message ? ` – ${error.message}` : ''})`);
      } else {
        const push = (data as { push?: { enqueued?: boolean; reason?: string } })?.push;
        setMsg(push?.enqueued
          ? 'Tesztjelzés sorba állt. Legfeljebb 5 percen belül csipognia kell a telefonnak.'
          : `Teszt nem ment ki: ${push?.reason === 'no_push_subscription' ? 'ezen a telefonon nincs élő feliratkozás' : push?.reason === 'no_push_consent' ? 'a push nincs bekapcsolva' : 'ismeretlen ok'}.`);
        await refresh();
      }
    } catch {
      setMsg('A tesztjelzés most nem küldhető el. Próbáld újra kicsit később.');
    } finally {
      setBusy(false);
    }
  }

  const ready = Boolean(status?.push_enabled && status?.push_consent && (status?.subscriptions ?? 0) > 0 && device);
  return (
    <div className="piac-card rounded-2xl p-5">
      <h3 className="font-serif text-lg font-bold text-[#211d1a]">Telefonjelzés tulajdonosnak</h3>
      <p className="mt-1 text-sm text-[#6b5f52]">
        Csipog, ha oldalhiba történik, új regisztráció, hirdetés, állás, bejelentés, hibajelentés vagy visszajelzés érkezik. Mások beszélgetéséről nem kapsz jelzést: üzenetről mindig az kap jelet, akinek írtak. Üzenettartalmat nem küldünk, azonos eseményt óránként összevonunk.
      </p>
      <p className="mt-3 text-sm font-semibold" role="status">
        {refreshError
          ? 'A jelzés állapota nem ismert.'
          : ready ? 'Ezen a telefonon élő a jelzés.' : 'Ezen a telefonon még nincs élő jelzés.'}
        {status ? ` Feliratkozások: ${status.subscriptions ?? 0}.` : ''}
        {pushReadiness() === 'unsupported' ? ' iPhone-on előbb tedd ki a PiacPrót a kezdőképernyőre, onnan nyisd meg.' : ''}
      </p>
      {refreshError && <p className="mt-2 text-sm text-[#7a1f2b]" role="alert">{refreshError}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {!ready && <button type="button" disabled={busy} onClick={enable} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2 font-bold text-white disabled:opacity-50">Jelzés bekapcsolása ezen a telefonon</button>}
        <button type="button" disabled={busy} onClick={test} className="min-h-[44px] rounded-full border border-[#7a1f2b] px-5 py-2 font-bold text-[#7a1f2b] disabled:opacity-50">Tesztjelzés küldése</button>
      </div>
      {msg && <p className="mt-3 text-sm text-[#6b5f52]" role="status">{msg}</p>}
    </div>
  );
}
