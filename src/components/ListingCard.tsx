import { Heart, MapPin, Gavel, Eye } from 'lucide-react';
import { useRouter } from '../lib/router';
import { formatPrice, formatRelativeTime, getOptimizedImageUrl } from '../lib/utils';
import { communityPriceLabel, distanceLabel, isCommunityType } from '../lib/community';
import VerifiedBadge, { ListingTypeBadge } from './VerifiedBadge';
import type { Listing } from '../lib/types';

const statusLabel: Record<string, { text: string; cls: string }> = {
  sold: { text: 'Elkelt', cls: 'bg-[#7a1f2b] text-white border-[#7a1f2b]' },
  ended: { text: 'Lezárult', cls: 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30' },
};

export default function ListingCard({ listing, priority = false, distanceKm }: { listing: Listing; priority?: boolean; distanceKm?: number }) {
  const { navigate } = useRouter();
  const imageUrl = listing.images?.[0] || '';
  const optimizedUrl = getOptimizedImageUrl(imageUrl, 480);
  const status = listing.status !== 'active' ? statusLabel[listing.status] : null;
  const isAuction = listing.listing_type === 'auction';
  const isCommunity = isCommunityType(listing.listing_type);
  const href = isAuction ? `/auction/${listing.id}` : `/listing/${listing.id}`;
  const displayPrice = isAuction && listing.auction ? listing.auction.current_price : listing.price;
  const priceText = isAuction ? formatPrice(displayPrice) : communityPriceLabel(listing.listing_type, displayPrice, formatPrice);

  return (
    <button
      onClick={() => navigate(href)}
      aria-label={`${listing.title} — ${priceText}`}
      className="piac-listing-card group text-left w-full overflow-hidden relative"
      style={{
        borderRadius: '18px',
        background: '#fffdf8',
        border: '1px solid #e3d5bd',
        boxShadow: '0 10px 30px rgba(90,60,30,.08)',
        transition: 'all 0.3s cubic-bezier(0.22,1,0.36,1)',
      }}
      onMouseEnter={(e) => {
        const el = e.currentTarget;
        el.style.transform = 'translateY(-5px) scale(1.012)';
        el.style.boxShadow = '0 22px 48px rgba(90,60,30,.16)';
        el.style.borderColor = '#c9a86a';
      }}
      onMouseLeave={(e) => {
        const el = e.currentTarget;
        el.style.transform = '';
        el.style.boxShadow = '0 10px 30px rgba(90,60,30,.08)';
        el.style.borderColor = '#e3d5bd';
      }}
    >
      <div className="relative aspect-[16/10] overflow-hidden" style={{ background: '#f3e7cf' }}>
        {imageUrl ? (
          <img src={optimizedUrl} alt={listing.title}
            loading={priority ? 'eager' : 'lazy'}
            decoding={priority ? 'sync' : 'async'}
            fetchPriority={priority ? 'high' : 'low'}
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
            className={`absolute inset-0 block h-full w-full object-cover group-hover:scale-[1.07] transition-transform duration-600 ease-out ${status ? 'opacity-55 grayscale-[50%]' : ''}`} />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-12 h-12 opacity-20 text-zinc-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
            <Heart className="w-3.5 h-3.5 text-red-400 fill-red-400" />
          </div>
        )}

        {/* Views badge — bottom right on hover */}
        {listing.views > 0 && (
          <div className="absolute bottom-2 right-2 flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[9px] text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity"
            style={{ background: 'rgba(255,253,248,0.92)', backdropFilter: 'blur(8px)' }}>
            <Eye className="w-2.5 h-2.5" />{listing.views}
          </div>
        )}
      </div>

      <div className="p-3.5 sm:p-4">
        <h3 className="font-semibold line-clamp-2 sm:min-h-[2.6em] text-[15px] leading-snug transition-colors duration-200"
          style={{ textShadow: 'none', fontFamily: "Georgia, 'Times New Roman', serif", color: '#211d1a' }}
          onMouseEnter={e => (e.currentTarget.style.color = '#7a1f2b')}
          onMouseLeave={e => (e.currentTarget.style.color = '')}>
          {listing.title}
        </h3>
        <div className="flex items-baseline gap-2 mt-1.5">
          <p className={`font-black text-lg leading-tight ${status ? 'text-zinc-600' : 'text-[#7a1f2b]'}`}
            style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
            {priceText}
          </p>
          {isAuction && listing.auction && listing.auction.bid_count > 0 && (
            <span className="text-[11px] text-zinc-600 font-medium">{listing.auction.bid_count} licit</span>
          )}
          {listing.negotiable && !isAuction && !isCommunity && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md"
              style={{ color: '#7a1f2b', background: '#f3e7cf', border: '1px solid #e3d5bd' }}>
              Alku
            </span>
          )}
        </div>
        <div className="flex items-center justify-between mt-2.5 text-zinc-600 text-[11px]">
          {listing.location && (
            <span className="flex items-center gap-1 mr-2 min-w-0">
              <MapPin className="w-3 h-3 flex-shrink-0 text-zinc-700" />
              <span className="text-zinc-500 break-words">
                {listing.settlement || listing.location}
                {distanceKm != null && Number.isFinite(distanceKm) ? ` · ${distanceLabel(distanceKm)}` : ''}
              </span>
            </span>
          )}
          <span className="flex-shrink-0 ml-auto text-zinc-600">{formatRelativeTime(listing.created_at)}</span>
        </div>
        {listing.seller && (
          <div className="mt-2 flex items-center gap-2">
            <span className="min-w-0 truncate text-[11px] font-semibold text-zinc-600">
              {listing.seller.full_name || listing.seller.username || 'PiacPro-tag'}
            </span>
            <VerifiedBadge profile={listing.seller} />
          </div>
        )}
      </div>

      {/* Bottom neon accent line on hover */}
      <div className="absolute bottom-0 left-0 right-0 h-[1.5px] opacity-0 group-hover:opacity-100 transition-opacity duration-300"
        style={{ background: 'linear-gradient(90deg, transparent, rgba(122,31,43,0.65) 50%, transparent)' }} />
    </button>
  );
}
