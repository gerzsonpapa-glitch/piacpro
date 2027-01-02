import { useEffect, useState } from 'react';
import { BellRing, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { enablePush, hasDevicePushSubscription, pushReadiness } from '../lib/pushClient';

/**
 * „Csipogjon, ha írnak nekem” kártya az Értesítések oldalon.
 *
 * A címzettnek szóló üzenetjelzés szerveroldalon működik (trigger +
 * outbox + küldő), de push csak akkor megy, ha a felhasználó ezen az
 * eszközön bekapcsolta. Ez a kártya teszi a bekapcsolást láthatóvá
 * minden bejelentkezett felhasználónak, nem csak a tulajdonosnak,
 * és tesztjelzéssel ellenőrizhetővé a saját telefonon.
 */
export default function MessageAlertCard() {
  const { user } = useAuth();
  const [state, setState] = useState<'loading' | 'on' | 'off' | 'category-off'>('loading');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const readiness = pushReadiness();

  useEffect(() => {
    if (!user) return;
    let live = true;
    Promise.all([
      supabase
        .from('notification_preferences')
        .select('push_enabled,push_consent_at,messages')
        .eq('user_id', user.id)
        .maybeSingle(),
      hasDevicePushSubscription(),
    ]).then(([{ data }, subscribed]) => {
      if (!live) return;
      if (data?.messages === false) setState('category-off');
      // A backend push_consent_at-ot is megkövetel: anélkül nem
      // mutatunk bekapcsoltat, hanem újra bekapcsolást kérünk.
      else setState(Boolean(data?.push_enabled) && Boolean(data?.push_consent_at) && subscribed ? 'on' : 'off');
    }, () => { if (live) setState('off'); });
    return () => { live = false; };
  }, [user]);

  if (!user) return null;

  async function handleEnable() {
    if (!user || busy) return;
    setBusy(true);
    setMessage('');
    // Az „Új üzenet” kategória is legyen bekapcsolva, különben a
    // szerver nem állítja sorba a jelzést.
    const { error: prefError } = await supabase
      .from('notification_preferences')
      .upsert({ user_id: user.id, messages: true, updated_at: new Date().toISOString() });
    if (prefError) {
      setMessage('A beállítást nem sikerült elmenteni. Próbáld újra később.');
      setBusy(false);
      return;
    }
    const result = await enablePush(user.id);
    setMessage(result.ok
      ? 'Bekapcsolva. Mostantól csipog ez az eszköz, ha írnak neked a PiacPrón.'
      : result.message);
    if (result.ok) setState('on');
    setBusy(false);
  }

  async function handleTest() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    const { data, error } = await supabase.rpc('send_my_message_test_alert');
    // Élő RPC-alak eltérhet (objektum / tömb / közvetlen enqueue-válasz):
    // minden alakot értelmezünk, ismeretlen okot sosem mutatunk
    // „push nincs bekapcsolva” üzenetként, hanem a valódi kóddal.
    const raw = (Array.isArray(data) ? data[0] : data) as
      | { push?: { enqueued?: boolean; reason?: string }; enqueued?: boolean; reason?: string }
      | null;
    const reason = raw?.push ?? (raw && ('enqueued' in raw || 'reason' in raw) ? raw : undefined);
    if (error) {
      setMessage(`A tesztjelzést nem sikerült elküldeni. Próbáld újra később. (Hibakód: ${error.code ?? 'ismeretlen'}${error.message ? ` – ${error.message}` : ''})`);
    } else if (reason?.enqueued) {
      setMessage('Tesztjelzés úton van: legfeljebb 5 percen belül csipog az eszközöd, zárolt képernyőn is.');
    } else if (reason?.reason === 'duplicate') {
      setMessage('Az előző tesztjelzés már úton van, percenként egyet küldünk.');
    } else if (reason?.reason === 'category_off') {
      setState('category-off');
      setMessage('Az „Új üzenet” jelzés ki van kapcsolva a beállításaidban.');
    } else if (reason?.reason === 'no_push_consent') {
      setState('off');
      setMessage('A jelzés hozzájárulása hiányzik a szerveren. Kapcsold be újra a jelzést ezen az eszközön, utána küldj tesztet.');
    } else if (reason?.reason === 'no_push_subscription') {
      setState('off');
      setMessage('Ezen az eszközön nincs élő feliratkozás. Kapcsold be újra a jelzést.');
    } else if (reason?.reason) {
      setMessage(`A tesztjelzés nem ment ki. (Ok: ${reason.reason}) Kapcsold be újra a jelzést ezen az eszközön, utána küldj tesztet.`);
      setState('off');
    } else {
      setMessage('A tesztjelzés válasza nem értelmezhető a szerverről. Kapcsold be újra a jelzést ezen az eszközön, utána küldj tesztet.');
      setState('off');
    }
    setBusy(false);
  }

  return (
    <section
      aria-label="Üzenetjelzés bekapcsolása"
      className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5"
    >
      <h2 className="flex items-center gap-2 font-serif text-xl font-bold">
        <BellRing className="h-5 w-5 shrink-0 text-[#7a1f2b]" aria-hidden="true" />
        Csipogjon, ha írnak neked?
      </h2>
      <p className="mt-1 text-sm text-[#6b5f52]">
        Ha bekapcsolod, ezen az eszközön jelzést kapsz, amikor valaki üzenetet
        küld neked a PiacPrón. Az üzenet tartalma a jelzésben nem látszik,
        csak az, hogy ki írt. Reklámot sosem küldünk.
      </p>

      {message && (
        <p role="status" className="mt-3 rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7] px-4 py-3 text-sm font-medium text-[#5f1620]">
          {message}
        </p>
      )}

      <p role="status" className="mt-3 text-sm font-bold text-[#5f1620]">
        Push állapota ezen az eszközön:{' '}
        {state === 'loading' ? 'ellenőrzés…'
          : state === 'on' ? 'bekapcsolva'
          : state === 'category-off' ? 'az „Új üzenet” kategória ki van kapcsolva'
          : readiness === 'unsupported' ? 'nem támogatott (iPhone-on kezdőképernyőre tett PiacPro kell)'
          : readiness === 'denied' ? 'letiltva a böngészőben'
          : readiness === 'not-configured' ? 'most nem kapcsolható be'
          : 'kikapcsolva'}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {state === 'on' && (
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#5f1620]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Bekapcsolva ezen az eszközön
          </span>
        )}
        <button
          type="button"
          onClick={() => void handleTest()}
          disabled={busy}
          className="min-h-[44px] rounded-full border border-[#e3d5bd] bg-[#f7f1e7] px-5 py-2.5 font-bold text-[#5f1620] disabled:opacity-50"
        >
          {busy ? 'Folyamatban…' : 'Teszt értesítés küldése'}
        </button>
        {state !== 'on' && readiness === 'ready' && (
          <button
            type="button"
            onClick={() => void handleEnable()}
            disabled={busy || state === 'loading'}
            className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 font-bold text-white disabled:opacity-50"
          >
            {busy ? 'Folyamatban…' : 'Jelzés bekapcsolása ezen az eszközön'}
          </button>
        )}
      </div>
      {state === 'on' ? null : readiness === 'unsupported' ? (
        <p className="mt-3 text-sm text-[#6b5f52]">
          Ez a böngésző nem tud jelzést küldeni. iPhone-on előbb add hozzá a
          PiacPrót a kezdőképernyőhöz (Megosztás → Főképernyőhöz adás), nyisd
          meg onnan, és itt kapcsold be a jelzést.
        </p>
      ) : readiness === 'denied' ? (
        <p className="mt-3 text-sm text-[#6b5f52]">
          Az értesítések le vannak tiltva ebben a böngészőben. A böngésző
          beállításaiban engedélyezheted újra, utána itt bekapcsolhatod.
        </p>
      ) : readiness === 'not-configured' ? (
        <p className="mt-3 text-sm text-[#6b5f52]">
          A jelzés ezen az eszközön most nem kapcsolható be. Próbáld újra később.
        </p>
      ) : null}
    </section>
  );
}
