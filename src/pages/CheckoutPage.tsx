import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { PUBLIC_LISTING_COLUMNS, fetchListingContact, mergeListingContact } from '../lib/listingColumns';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import type { Listing } from '../lib/types';
import { formatPrice } from '../lib/utils';
import {
  Package, Truck, MapPin, CheckCircle,
  MessageCircle, Phone, Mail, Handshake
} from 'lucide-react';
import { useNotification } from '../contexts/NotificationContext';
import { findOrCreateConversation, sendConversationMessage } from '../lib/conversations';
import { runResilient, CORE_LISTING_DETAIL_COLUMNS, MINIMAL_LISTING_DETAIL_COLUMNS, CORE_PROFILE_COLUMNS } from '../lib/resilientQuery';
import Breadcrumb from '../components/navigation/Breadcrumb';
import FlowInfoBar from '../components/navigation/FlowInfoBar';
import Avatar from '../components/Avatar';
import { DELIVERY_CLARIFICATION } from '../lib/deliveryOptions';
import PageArtwork from '../components/PageArtwork';
import { isLegacyZoneImage } from '../lib/defaultArtwork';

const DELIVERY_OPTIONS = [
  {
    id: 'gls',
    name: 'GLS futár',
    desc: 'Az eladó adja fel GLS-nél',
    feeLabel: 'Díj: egyeztetés szerint',
    note: 'Az eladó adja fel maga a GLS-nél — a PiacPro nem rendel futárt. A díjat és ki fizeti, az eladóval egyeztessétek.',
    Icon: Truck,
  },
  {
    id: 'magyar-posta',
    name: 'Magyar Posta',
    desc: 'Az eladó adja fel a Postán',
    feeLabel: 'Díj: egyeztetés szerint',
    note: 'Az eladó adja fel maga a Postán — a PiacPro nem intézi a szállítást. A díjat és ki fizeti, az eladóval egyeztessétek.',
    Icon: Package,
  },
  { id: 'courier', name: 'Futár', desc: 'Az eladó rendeli a futárt', feeLabel: 'Díj: egyeztetés szerint', note: 'Az eladó rendeli és adja fel maga a futárnál — a PiacPro nem rendel futárt. A díjat és ki fizeti, az eladóval egyeztessétek.', Icon: Truck },
  { id: 'parcel-locker', name: 'Csomagautomata', desc: 'Az eladó adja fel automatában', feeLabel: 'Díj: egyeztetés szerint', note: 'Az eladó adja fel maga a csomagautomatában — a PiacPro nem intézi a szállítást. Az automatát, a díjat és ki fizeti, az eladóval egyeztessétek.', Icon: Package },
  {
    id: 'personal',
    name: 'Személyes átvétel',
    desc: 'Egyeztetett helyen és időpontban',
    feeLabel: 'Nincs szállítási díj',
    note: 'Az eladóval egyeztetett helyen és időpontban veszed át személyesen.',
    Icon: Handshake,
  },
];

export default function CheckoutPage() {
  const { user, loading: authLoading } = useAuth();
  const { params, navigate } = useRouter();
  const { showToast } = useNotification();
  const id = params.id;

  const [listing, setListing] = useState<Listing | null>(null);
  const [selectedDelivery, setSelectedDelivery] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [convId, setConvId] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate(`/login?next=${encodeURIComponent(`/checkout/${id}`)}`); return; }
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) { setUnavailable(true); return; }
    let cancelled = false;
    setLoadError(false);
    // Ugyanaz az ellenálló fokozat, mint a hirdetés-részletezőn: teljes ->
    // core (egyszerű eladó-join) -> minimális (join nélkül). Korábban egyetlen
    // teljes lekérdezés futott, így egyetlen hiányzó/nem grantolt oszlop
    // (pl. eladó-profil mező) az egész oldalt „nem elérhető”-vé tette, pedig
    // a hirdetés részletezője megnyílt. Lekérdezési hiba != nem létező
    // hirdetés: hibánál újrapróbálás jár, nem „már nem elérhető”.
    const sellerColumns = 'seller:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,is_piacpro_owner,public_badge_role,created_at,updated_at)';
    runResilient(
      (select) => supabase.from('listings').select(select).eq('id', id).maybeSingle(),
      `${PUBLIC_LISTING_COLUMNS}, ${sellerColumns}`,
      `${CORE_LISTING_DETAIL_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS})`,
      MINIMAL_LISTING_DETAIL_COLUMNS,
    ).then(async ({ data, error }) => {
      if (cancelled) return;
      if (error) { setLoadError(true); return; }
      const row = data as { id: string; seller_id: string; status: string; moderation_status?: string | null; title: string } | null;
      // Függő moderációjú hirdetésre közvetlen /checkout URL-lel sem lehet
      // átvételt egyeztetni (a részletező gombja is tiltja).
      if (!row || row.status !== 'active' || (row.moderation_status != null && row.moderation_status !== 'active')) {
        setUnavailable(true); return;
      }
      if (row.seller_id === user.id) { navigate(`/listing/${id}`); return; }
      const { contact } = await fetchListingContact(supabase, row.id);
      if (cancelled) return;
      setListing(mergeListingContact(row, contact) as unknown as Listing);
      setMessage(`Szia! Érdeklődöm a(z) "${row.title}" hirdetésed iránt. Megvan még?`.slice(0, 2000));
    }, () => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [user, authLoading, id, reloadKey, navigate]);

  const knownDelivery = listing?.delivery_options?.length
    ? DELIVERY_OPTIONS.filter((d) => listing.delivery_options.includes(d.id))
    : null;
  // Ismeretlen átadási mód(ok) esetén személyes átvétel a fallback,
  // különben üres választóval zsákutcába kerülne a vevő.
  const unknownDeliveryOnly = knownDelivery !== null && knownDelivery.length === 0;
  const availableDelivery = knownDelivery === null
    ? DELIVERY_OPTIONS
    : unknownDeliveryOnly
      ? DELIVERY_OPTIONS.filter((d) => d.id === 'personal')
      : knownDelivery;
  const deliveryOption = DELIVERY_OPTIONS.find((d) => d.id === selectedDelivery);
  const missing: string[] = [];
  if (!selectedDelivery) missing.push('válaszd ki, hogyan jut el hozzád');
  else if (selectedDelivery !== 'personal' && deliveryAddress.trim().length <= 5) {
    missing.push('add meg a szállítási címet (irányítószám, város, utca, házszám)');
  }
  if (!message.trim()) missing.push('írj üzenetet az eladónak');
  const canProceed = missing.length === 0;

  async function confirmAndContact() {
    if (!listing || !user || !canProceed || loading) return;
    setLoading(true);
    try {

    const { id: cid, error: convError } = await findOrCreateConversation({
      buyerId: user.id,
      sellerId: listing.seller_id,
      context: { kind: 'listing', listingId: listing.id },
    });

    if (!cid) {
      showToast('error', 'Hiba történt', convError ?? 'A kapcsolatfelvétel sikertelen. Kérjük, próbáld újra.');
      setLoading(false);
      return;
    }

    const deliveryInfo = selectedDelivery === 'personal'
      ? 'Személyes átvételt szeretnék.'
      : `Szállítást kérek: ${deliveryOption?.name}${deliveryAddress ? ` — Cím: ${deliveryAddress}` : ''}. A feladást kérlek te intézd, a PiacPro nem rendel futárt; a díjat és ki fizeti, itt egyeztessük.`;

    const fullMessage = `${message}\n\n${deliveryInfo}`;

    const { error: msgError } = await sendConversationMessage({
      conversationId: cid,
      senderId: user.id,
      content: fullMessage,
    });

    if (msgError) {
      showToast('error', 'Hiba történt', msgError);
      setLoading(false);
      return;
    }

    setConvId(cid);
    setDone(true);
    } catch {
      showToast('error', 'Hiba történt', 'A kapcsolatfelvétel most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    } finally {
      setLoading(false);
    }
  }

  if (done && convId) {
    return (
      <div className="max-w-md mx-auto text-center py-16 space-y-5">
        <div className="w-20 h-20 piac-bubble rounded-full flex items-center justify-center mx-auto">
          <CheckCircle className="w-10 h-10 text-[#7a1f2b]" />
        </div>
        <div>
          <h1 className="text-2xl font-bold mb-2">Üzenet elküldve!</h1>
          <p className="text-[#6b5f52] text-sm leading-relaxed">
            Üzeneted elküldve. Az eladó az üzenetek között válaszolhat.
          </p>
        </div>
        <div className="flex gap-3 justify-center">
          <button onClick={() => navigate(`/chat/${convId}`)}
            className="flex min-h-[44px] items-center gap-2 piac-pill-active text-[#ffffff] px-5 py-3 rounded-xl font-medium text-sm">
            <MessageCircle className="w-4 h-4" />Üzenetek megnyitása
          </button>
          <button onClick={() => navigate('/')}
            className="min-h-[44px] piac-pill text-[#6b5f52] px-5 py-3 rounded-xl font-medium text-sm hover:text-[#211d1a] transition-colors">
            Főoldal
          </button>
        </div>
      </div>
    );
  }

  if (loadError) return <div className="text-center py-20"><p className="text-lg font-bold text-[#211d1a]">A hirdetést most nem sikerült betölteni.</p><p className="mt-2 text-sm text-[#6b5f52]">Ez betöltési hiba, nem azt jelenti, hogy a hirdetés megszűnt.</p><div className="mt-5 flex flex-wrap justify-center gap-3"><button type="button" onClick={() => setReloadKey((k) => k + 1)} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">Újrapróbálom</button><button type="button" onClick={() => navigate(`/listing/${id}`)} className="min-h-[44px] rounded-full px-6 py-3 font-bold text-[#7a1f2b]" style={{ border: '1px solid #e3d5bd', background: '#fffdf8' }}>Vissza a hirdetéshez</button></div></div>;
  if (unavailable) return <div className="text-center py-20"><p className="text-lg font-bold text-[#211d1a]">Ez a hirdetés már nem elérhető.</p><button type="button" onClick={() => navigate('/search')} className="mt-5 min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">Hirdetések böngészése</button></div>;
  if (!listing) {
    return <div className="text-center py-20 text-[#6b5f52]">Betöltés…</div>;
  }

  return (
    <div className="max-w-2xl mx-auto">
      <Breadcrumb items={[
        { label: 'Főoldal', path: '/' },
        { label: 'Hirdetések', path: '/search' },
        { label: listing.title, path: `/listing/${listing.id}` },
        { label: 'Átvétel egyeztetése' },
      ]} />

      <h1 className="text-2xl font-bold mb-4">Átvétel egyeztetése</h1>
      <FlowInfoBar variant="checkout" />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Main */}
        <div className="lg:col-span-2 space-y-4">

          {/* Delivery selection */}
          <div className="piac-card rounded-3xl p-6 space-y-4">
            <h2 className="font-semibold flex items-center gap-2 text-[#211d1a]">
              <Truck className="w-5 h-5 text-[#7a1f2b]" />Hogyan jut el hozzád?
            </h2>
            <p className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed text-[#5c554d]" style={{ background: '#fffaf0', border: '1px solid #e3d5bd' }}>{DELIVERY_CLARIFICATION}</p>
            {unknownDeliveryOnly && (
              <p role="status" className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed text-[#5f1620]" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
                Az eladó által megadott átadási mód nem ismerhető fel, ezért személyes átvételt ajánlunk — a részleteket egyeztesd az eladóval az üzenetben.
              </p>
            )}
            <div className="space-y-2">
              {availableDelivery.map((opt) => {
                const Icon = opt.Icon;
                const active = selectedDelivery === opt.id;
                return (
                  <div key={opt.id}>
                    <button type="button" aria-pressed={active} onClick={() => setSelectedDelivery(opt.id)}
                      className={`w-full flex min-h-[44px] flex-wrap items-center gap-x-4 gap-y-1 p-4 rounded-2xl transition-all border ${
                        active
                          ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/30 text-[#5f1620]'
                          : 'piac-pill border-transparent hover:border-white/10'
                      }`}>
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${active ? 'bg-[#7a1f2b]/20' : 'piac-bubble'}`}>
                        <Icon className={`w-5 h-5 ${active ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`} />
                      </div>
                      <div className="min-w-0 flex-1 basis-40 text-left">
                        <p className={`font-medium text-sm [overflow-wrap:anywhere] ${active ? 'text-[#5f1620]' : 'text-[#211d1a]'}`}>{opt.name}</p>
                        <p className="text-xs text-[#6b5f52] mt-0.5 [overflow-wrap:anywhere]">{opt.desc}</p>
                      </div>
                      <span className={`w-full pl-14 text-left font-semibold text-sm [overflow-wrap:anywhere] sm:w-auto sm:pl-0 sm:text-right ${active ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`}>
                        {opt.feeLabel}
                      </span>
                    </button>
                    {active && (
                      <div className="mx-1 -mt-1 mb-1 px-4 py-2.5 bg-[#7a1f2b]/8 border border-[#7a1f2b]/20 rounded-b-2xl flex items-start gap-2">
                        <span className="text-[#7a1f2b] mt-0.5 flex-shrink-0 text-xs">i</span>
                        <p className="text-xs text-[#6b5f52] leading-relaxed">{opt.note}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {selectedDelivery && selectedDelivery !== 'personal' && (
              <div>
                <label htmlFor="checkout-address" className="block text-sm font-medium text-[#211d1a] mb-1.5 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#6b5f52]" />Szállítási cím
                </label>
                <textarea id="checkout-address" value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)}
                  rows={2} maxLength={2000} placeholder="Irányítószám, város, utca, házszám"
                  aria-describedby="checkout-address-count"
                  className="min-h-[44px] w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none text-sm" />
                <p id="checkout-address-count" className="mt-1 text-right text-xs text-[#6b5f52]">{deliveryAddress.length} / 2000</p>
              </div>
            )}
          </div>

          {/* Message to seller */}
          <div className="piac-card rounded-3xl p-6 space-y-3">
            <h2 className="font-semibold flex items-center gap-2 text-[#211d1a]">
              <MessageCircle className="w-5 h-5 text-[#7a1f2b]" />Üzenet az eladónak
            </h2>
            <textarea id="checkout-message" aria-label="Üzenet az eladónak" value={message} onChange={(e) => setMessage(e.target.value)}
              rows={4} maxLength={2000} placeholder="Írj üzenetet az eladónak…"
              aria-describedby="checkout-message-count"
              className="min-h-[44px] w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none text-sm leading-relaxed" />
            <p id="checkout-message-count" className="text-right text-xs text-[#6b5f52]">{message.length} / 2000</p>
            <p className="text-xs text-[#5c5145]">Az átvételi mód és a megadott cím csak az eladónak szóló üzenetbe kerül be — futárnak a PiacPro nem továbbítja, a feladást az eladó intézi maga.</p>
          </div>

          {/* Submit */}
          {missing.length > 0 && (
            <div role="status" className="rounded-2xl px-4 py-3 text-sm" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd', color: '#5f1620' }}>
              <p className="font-bold">Még hiányzik:</p>
              <ul className="mt-1 list-disc pl-5">
                {missing.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          )}
          <button onClick={confirmAndContact} disabled={!canProceed || loading}
            className="min-h-[44px] w-full py-4 piac-pill-active text-[#ffffff] font-semibold rounded-2xl transition-all hover:scale-[1.01] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
            <MessageCircle className="w-5 h-5" />
            {loading ? 'Küldés…' : 'Üzenet elküldése'}
          </button>
        </div>

        {/* Sidebar */}
        <div className="lg:col-span-1">
          <div className="piac-card rounded-3xl p-5 sticky top-24 space-y-4">
            {/* Product */}
            <div>
              <p className="text-xs text-[#6b5f52] mb-2">Hirdetés</p>
              <div className="flex gap-3">
                {listing.images?.find((url) => !isLegacyZoneImage(url)) ? (
                  <img src={listing.images.find((url) => !isLegacyZoneImage(url))} alt={listing.title}
                    className="w-14 h-14 object-cover rounded-xl flex-shrink-0" />
                ) : (
                  <div className="h-14 w-14 flex-shrink-0 overflow-hidden rounded-xl">
                    <PageArtwork variant="marketplace" label={listing.title} compact />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-[#211d1a] [overflow-wrap:anywhere]">{listing.title}</p>
                  <p className="text-[#7a1f2b] font-bold text-sm mt-0.5">{formatPrice(listing.price)}</p>
                </div>
              </div>
            </div>

            {/* Seller info */}
            {listing.seller && (
              <div className="border-t border-white/5 pt-4">
                <p className="text-xs text-[#6b5f52] mb-2">Eladó</p>
                <div className="flex items-center gap-2">
                  <Avatar src={listing.seller.avatar_url} name={listing.seller.full_name || listing.seller.username} size="sm" rounded="xl" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#211d1a] [overflow-wrap:anywhere]">
                      {listing.seller.full_name || listing.seller.username || 'Névtelen'}
                    </p>
                    {listing.seller.location && (
                      <p className="text-xs text-[#6b5f52] flex items-center gap-1">
                        <MapPin className="w-3 h-3" />{listing.seller.location}
                      </p>
                    )}
                  </div>
                </div>
                {(listing.phone || listing.contact_email) && (
                  <div className="mt-2 space-y-1">
                    {listing.phone && (
                      <a href={`tel:${listing.phone}`}
                        className="flex min-h-[44px] min-w-0 items-center gap-2 text-xs text-[#6b5f52] hover:text-[#ffffff] transition-colors [overflow-wrap:anywhere]">
                        <Phone className="w-3.5 h-3.5 text-[#7a1f2b]" />{listing.phone}
                      </a>
                    )}
                    {listing.contact_email && (
                      <a href={`mailto:${listing.contact_email}`}
                        className="flex min-h-[44px] min-w-0 items-center gap-2 text-xs text-[#6b5f52] hover:text-[#ffffff] transition-colors [overflow-wrap:anywhere]">
                        <Mail className="w-3.5 h-3.5 text-[#7a1f2b]" />{listing.contact_email}
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Summary */}
            {deliveryOption && (
              <div className="border-t border-white/5 pt-4 space-y-1.5 text-sm">
                <div className="flex justify-between text-[#6b5f52]">
                  <span>Termék</span>
                  <span>{formatPrice(listing.price)}</span>
                </div>
                <div className="flex justify-between text-[#6b5f52]">
                  <span>Szállítás</span>
                  <span>{deliveryOption.feeLabel}</span>
                </div>
                <p className="text-xs text-[#6b5f52] leading-relaxed">
                  Szállítási díjat nem írunk ki, mert csomagonként eltérhet, és nem a PiacPrónak fizetendő. A PiacPro nem rendel futárt: a feladást az eladó intézi, a pontos díjat, ki fizeti és a fizetési módot vele egyezteted az üzenetekben.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
