import { useCallback, useEffect, useRef, useState } from 'react';
import { Heart, MapPin, Gavel, Eye } from 'lucide-react';
import { useRouter } from '../lib/router';
import { formatPrice, formatRelativeTime, getImageSrcSet, getOptimizedImageUrl } from '../lib/utils';
import { formatPersonName, formatPlaceName } from '../lib/displayText';
import {
  communityPriceLabel, communityResolutionLabel, distanceLabel, eventDateLabel,
  helpUrgencyLabel, isApprovedUrgentHelp, isCommunityType,
} from '../lib/community';
import VerifiedBadge, { ListingTypeBadge } from './VerifiedBadge';
import type { Listing } from '../lib/types';

const statusLabel: Record<string, { text: string; cls: string }> = {
  sold: { text: 'Elkelt', cls: 'bg-[#7a1f2b] text-white border-[#7a1f2b]' },
  ended: { text: 'Lezárult', cls: 'bg-[#f3e7cf] text-[#4a4239] border-[#e3d5bd]' },
};

export default function ListingCard({ listing, priority = false, distanceKm }: { listing: Listing; priority?: boolean; distanceKm?: number }) {
  const { navigate } = useRouter();
  // Képmező alakja eltérhet (tömb, JSON-szöveg, üres első elem):
  // az első használható URL-t vesszük, különben üres placeholder marad.
  const rawImages: unknown = listing.images;
  const imageList: string[] = Array.isArray(rawImages)
    ? rawImages.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    : typeof rawImages === 'string' && rawImages.trim()
      ? (() => { try { const parsed: unknown = JSON.parse(rawImages); return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : [rawImages.trim()]; } catch { return [rawImages.trim()]; } })()
      : [];
  const imageUrl = imageList[0] || '';
  const cardDate = [listing.created_at, listing.updated_at, listing.bumped_at]
    .find((d) => d && !Number.isNaN(new Date(d).getTime())) || '';
  const optimizedUrl = getOptimizedImageUrl(imageUrl, 720);
  const resolution = communityResolutionLabel(listing);
  const status = listing.status !== 'active'
    ? (resolution ? { text: resolution, cls: 'bg-[#7a1f2b] text-white border-[#7a1f2b]' } : statusLabel[listing.status])
    : null;
  const eventLabel = listing.listing_type === 'event' ? eventDateLabel(listing) : null;
  const urgencyLabel = helpUrgencyLabel(listing);
  const isAuction = listing.listing_type === 'auction';
  const isCommunity = isCommunityType(listing.listing_type);
  const href = isAuction ? `/auction/${listing.id}` : `/listing/${listing.id}`;
  const displayPrice = isAuction && listing.auction ? listing.auction.current_price : listing.price;
  const priceText = isAuction ? formatPrice(displayPrice) : communityPriceLabel(listing.listing_type, displayPrice, formatPrice);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  // Képbetöltési lépcsők: 0 = render thumbnail (srcSet), 1 = kisebb render,
  // 2 = eredeti fájl. Hideg Supabase render-transform első kérésre lassú
  // lehet (>20 mp placeholder volt reload után, második reloadra cache-ből
  // azonnal jött), ezért hiba VAGY időkorlát esetén lépcsőt váltunk, a
  // placeholder nem ragadhat be.
  const [imageStage, setImageStage] = useState(0);
  const [imageVisible, setImageVisible] = useState(priority);
  const imageBoxRef = useRef<HTMLDivElement | null>(null);
  const imageStageRef = useRef(0);
  useEffect(() => { setImageLoaded(false); setImageFailed(false); imageStageRef.current = 0; setImageStage(0); }, [imageUrl]);
  const advanceImageStage = useCallback(() => {
    if (imageStageRef.current >= 2) { setImageFailed(true); return; }
    imageStageRef.current += 1;
    setImageLoaded(false);
    setImageStage(imageStageRef.current);
  }, []);
  // Lazy képeknél az időkorlát csak akkor induljon, amikor a kártya
  // tényleg látszik, különben a képernyő alatti kártyák feleslegesen
  // eredetire váltanának, mielőtt a böngésző elkezdené tölteni őket.
  useEffect(() => {
    if (priority || imageVisible) return;
    const node = imageBoxRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') { setImageVisible(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setImageVisible(true); observer.disconnect(); }
    }, { rootMargin: '200px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [priority, imageVisible]);
  useEffect(() => {
    // Eredeti fájlnál nincs időkorlát: az progresszíven látszik töltés
    // közben is, nem szabad placeholderre visszaváltani miatta.
    if (!imageUrl || imageLoaded || imageFailed || !imageVisible || imageStage >= 2) return;
    const timer = window.setTimeout(advanceImageStage, priority ? 2500 : 4000);
    return () => window.clearTimeout(timer);
  }, [imageUrl, imageLoaded, imageFailed, imageVisible, imageStage, priority, advanceImageStage]);
  // Cache-elt képnél a load esemény elmaradhat, mielőtt a React handler
  // rákerülne; a complete/naturalWidth ellenőrzés ilyenkor is feloldja
  // a placeholdert.
  const imageRef = useCallback((node: HTMLImageElement | null) => {
    if (!node || !node.complete) return;
    if (node.naturalWidth > 0) setImageLoaded(true);
    else if (node.src) advanceImageStage();
  }, [advanceImageStage]);
  const imageSrc = imageStage >= 2 ? imageUrl : imageStage === 1 ? getOptimizedImageUrl(imageUrl, 400) : optimizedUrl;

  return (
    <button
      type="button"
      onClick={() => navigate(href)}
      aria-label={`${listing.title} — ${priceText}`}
      className="piac-listing-card group text-left w-full min-w-0 overflow-hidden relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
      style={{
        borderRadius: '18px',
        background: '#fffdf8',
        border: '1px solid #e3d5bd',
        boxShadow: '0 10px 30px rgba(90,60,30,.08)',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
      }}
    >
      <div ref={imageBoxRef} className="relative aspect-[16/10] overflow-hidden" style={{ background: '#e8dcc4' }}>
        {imageUrl && !imageFailed ? (
          <>
            {!imageLoaded && (
              <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center" style={{ background: '#f3e7cf' }}>
                <svg className="w-10 h-10 text-[#c9b48c]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </div>
            )}
            {/* Elmosott háttér tölti ki a képterületet, fő kép vágás nélkül
                látszik: álló képnél sincs nagy üres bézs felület. */}
            <img key={`bg-${imageStage}-${imageSrc}`} src={imageSrc} alt="" aria-hidden="true"
              loading={priority ? 'eager' : 'lazy'} decoding="async"
              className={`piac-card-img-bg absolute inset-0 block h-full w-full scale-125 object-cover blur-2xl saturate-150 transition-opacity duration-150 ${imageLoaded || imageStage >= 2 ? 'opacity-100' : 'opacity-0'}`} />
            <img key={`${imageStage}-${imageSrc}`} ref={imageRef} src={imageSrc} srcSet={imageStage === 0 ? getImageSrcSet(imageUrl,[480,720]) : undefined} alt="" aria-hidden="true" width={640} height={400}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              fetchPriority={priority ? 'high' : 'low'}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 33vw, 25vw"
              onLoad={() => setImageLoaded(true)}
              onError={advanceImageStage}
              className={`piac-card-img-main absolute inset-0 block h-full w-full object-contain transition-opacity duration-150 ${imageLoaded || imageStage >= 2 ? (status ? 'opacity-55 grayscale-[50%]' : 'opacity-100') : 'opacity-0'}`} />
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <svg aria-hidden="true" className="w-12 h-12 text-[#c9b48c]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
        )}

        {/* Bottom gradient for text legibility */}
        <div className="absolute inset-x-0 bottom-0 h-20 pointer-events-none"
          style={{ background: 'linear-gradient(to top, rgba(247,241,231,0.18) 0%, transparent 100%)' }} />

        {/* Status overlay */}
        {status && (
          <div className="absolute inset-0 flex items-center justify-center" style={{ backdropFilter: 'blur(2px)', background: 'rgba(247,241,231,0.55)' }}>
            <span className={`text-sm font-bold px-4 py-1.5 rounded-2xl border shadow-xl ${status.cls} -rotate-6`}>
              {status.text}
            </span>
          </div>
        )}

        {/* Auction badge */}
        {isAuction && !status && (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1 px-2 py-1 rounded-xl text-[10px] font-bold text-white"
            style={{ background: '#7a1f2b' }}>
            <Gavel className="w-3 h-3" />Aukció
          </span>
        )}

        {/* Community type badge */}
        {isCommunity && !status && (
          <span className="absolute top-2.5 left-2.5">
            <ListingTypeBadge type={listing.listing_type} />
          </span>
        )}

        {/* Featured badge */}
        {listing.is_featured && !status && !isAuction && !isCommunity && (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-bold"
            style={{ background: '#7a1f2b', color: '#fff' }}>
            Kiemelt
          </span>
        )}

        {/* Favorite heart */}
        {listing.is_favorited && (
          <div className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center"
            style={{ background: 'rgba(255,253,248,0.92)', backdropFilter: 'blur(12px)', border: '1px solid #e3d5bd' }}>
            <Heart aria-hidden="true" className="w-3.5 h-3.5 text-[#7a1f2b] fill-[#7a1f2b]" />
          </div>
        )}

        {/* Views badge — bottom right on hover */}
        {listing.views > 0 && (
          <div className="absolute bottom-2 right-2 flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[11px] font-medium text-[#6b5f52] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
            style={{ background: 'rgba(255,253,248,0.92)', backdropFilter: 'blur(8px)' }}>
            <Eye className="w-2.5 h-2.5" />{listing.views}
          </div>
        )}
      </div>

      <div className="p-3.5 sm:p-4">
        <h3 className="font-semibold line-clamp-2 min-h-[2.6em] text-[15px] leading-snug transition-colors duration-200 [overflow-wrap:anywhere]"
          style={{ textShadow: 'none', fontFamily: "Georgia, 'Times New Roman', serif", color: '#211d1a' }}
          onMouseEnter={e => (e.currentTarget.style.color = '#7a1f2b')}
          onMouseLeave={e => (e.currentTarget.style.color = '')}>
          {listing.title}
        </h3>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mt-1.5 min-w-0">
          <p className={`font-black text-lg leading-tight [overflow-wrap:anywhere] ${status ? 'text-[#6b5f52]' : 'text-[#7a1f2b]'}`}
            style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
            {priceText}
          </p>
          {isAuction && listing.auction && listing.auction.bid_count > 0 && (
            <span className="text-[11px] text-[#6b5f52] font-medium">{listing.auction.bid_count} licit</span>
          )}
          {listing.negotiable && !isAuction && !isCommunity && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md"
              style={{ color: '#7a1f2b', background: '#f3e7cf', border: '1px solid #e3d5bd' }}>
              Alku
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mt-2.5 text-[#6b5f52] text-[11px]">
          {listing.location && (
            <span className="flex items-center gap-1 mr-2 min-w-0">
              <MapPin aria-hidden="true" className="w-3 h-3 flex-shrink-0 text-[#7a1f2b]" />
              <span className="text-[#6b5f52] [overflow-wrap:anywhere]">
                {formatPlaceName(listing.settlement || listing.location)}
                {distanceKm != null && Number.isFinite(distanceKm) ? ` · ${distanceLabel(distanceKm)}` : ''}
              </span>
            </span>
          )}
          {cardDate && <span className="flex-shrink-0 ml-auto text-[#6b5f52]">{formatRelativeTime(cardDate)}</span>}
        </div>
        {(eventLabel || listing.event_place || urgencyLabel) && (
          <p className="mt-2 text-[11px] font-semibold leading-snug" style={{ color: isApprovedUrgentHelp(listing) ? '#7a1f2b' : '#5c554d' }}>
            {urgencyLabel}
            {eventLabel ? `${urgencyLabel ? ' · ' : ''}${eventLabel}` : ''}
            {listing.event_place ? ` · ${listing.event_place}` : ''}
          </p>
        )}
        {listing.seller && (
          <div className="mt-2 flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-[11px] font-semibold text-[#4a4239]">
              {formatPersonName(listing.seller.full_name) || listing.seller.username || 'PiacPro-tag'}
            </span>
            <VerifiedBadge profile={listing.seller} className="shrink-0" />
          </div>
        )}
      </div>

      {/* Bottom neon accent line on hover */}
      <div className="absolute bottom-0 left-0 right-0 h-[1.5px] opacity-0 group-hover:opacity-100 transition-opacity duration-300"
        style={{ background: 'linear-gradient(90deg, transparent, rgba(122,31,43,0.65) 50%, transparent)' }} />
    </button>
  );
}
