import { useEffect, useState } from 'react';
import { Heart, Leaf, MapPin, Star, Store } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useRouter } from '../../lib/router';
import FollowButton from './FollowButton';

/**
 * Kedvenc termelők és vállalkozók.
 * A követés (profile_follows) adja a tárolást: aki egy termelőt vagy
 * vállalkozást követ/kedvencnek jelöl, itt találja meg őket a
 * kedvenc hirdetések mellett. Csak saját fiók adatai kérhetők le.
 */
export interface FollowedFavorite {
  kind: 'producer' | 'business';
  id: string;
  ownerId: string;
  name: string;
  slug: string | null;
  imageUrl: string | null;
  location: string | null;
  avgRating: number;
  reviewCount: number;
}

export async function loadFollowedFavorites(userId: string): Promise<FollowedFavorite[]> {
  try {
    const { data: follows, error } = await supabase
      .from('profile_follows')
      .select('target_type, target_id, created_at')
      .eq('follower_id', userId)
      .in('target_type', ['producer', 'business'])
      .order('created_at', { ascending: false })
      .limit(200);
    if (error || !follows?.length) return [];
    const producerIds = follows.filter((f) => f.target_type === 'producer').map((f) => f.target_id);
    const businessIds = follows.filter((f) => f.target_type === 'business').map((f) => f.target_id);
    const [producersRes, businessesRes] = await Promise.all([
      producerIds.length
        ? supabase.from('producers')
            .select('id,user_id,name,slug,avatar_url,location,avg_rating,review_count,is_active')
            .in('id', producerIds)
        : Promise.resolve({ data: [] as never[], error: null }),
      businessIds.length
        ? supabase.from('local_businesses')
            .select('id,owner_id,name,slug,logo_url,location,avg_rating,review_count,is_active,is_approved')
            .in('id', businessIds)
        : Promise.resolve({ data: [] as never[], error: null }),
    ]);
    const byKey = new Map<string, FollowedFavorite>();
    for (const p of (producersRes.data ?? []) as Array<Record<string, unknown>>) {
      if (p.is_active === false) continue;
      byKey.set(`producer:${p.id}`, {
        kind: 'producer', id: String(p.id), ownerId: String(p.user_id ?? ''),
        name: String(p.name ?? 'Termelő'), slug: (p.slug as string) || null,
        imageUrl: (p.avatar_url as string) || null, location: (p.location as string) || null,
        avgRating: Number(p.avg_rating ?? 0), reviewCount: Number(p.review_count ?? 0),
      });
    }
    for (const b of (businessesRes.data ?? []) as Array<Record<string, unknown>>) {
      if (b.is_active === false || b.is_approved === false) continue;
      byKey.set(`business:${b.id}`, {
        kind: 'business', id: String(b.id), ownerId: String(b.owner_id ?? ''),
        name: String(b.name ?? 'Vállalkozás'), slug: (b.slug as string) || null,
        imageUrl: (b.logo_url as string) || null, location: (b.location as string) || null,
        avgRating: Number(b.avg_rating ?? 0), reviewCount: Number(b.review_count ?? 0),
      });
    }
    return follows
      .map((f) => byKey.get(`${f.target_type}:${f.target_id}`))
      .filter((item): item is FollowedFavorite => Boolean(item));
  } catch {
    return [];
  }
}

export default function FollowedFavoritesSection({
  userId,
  onCountChange,
}: {
  userId: string;
  onCountChange?: (count: number) => void;
}) {
  const { navigate } = useRouter();
  const [items, setItems] = useState<FollowedFavorite[] | null>(null);

  useEffect(() => {
    let alive = true;
    void loadFollowedFavorites(userId).then((next) => {
      if (!alive) return;
      setItems(next);
      onCountChange?.(next.length);
    });
    return () => { alive = false; };
    // onCountChange szándékosan nincs a függőségek között: csak betöltéskor jelez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  if (items === null) {
    return (
      <div role="status" aria-label="Kedvenc termelők és vállalkozók betöltése" className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-piac-lg border border-piac-line bg-piac-ivory" />
        ))}
      </div>
    );
  }

  return (
    <section aria-labelledby="followed-favorites-title" className="space-y-3">
      <h3 id="followed-favorites-title" className="flex items-center gap-2 font-serif text-lg font-bold text-piac-graphite">
        <Heart className="h-5 w-5 text-piac-burgundy" aria-hidden="true" />
        Kedvenc termelők és vállalkozók
        <span className="text-sm font-normal text-piac-muted">({items.length})</span>
      </h3>
      {items.length === 0 ? (
        <div className="rounded-piac-lg border border-dashed border-piac-line bg-piac-paper p-5 text-sm text-piac-muted">
          <p>Még nincs kedvenc termelőd vagy vállalkozód. A termelői és vállalkozói profilokon a „Kedvencekhez” gombbal tudsz kedvencnek jelölni.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => navigate('/producers')} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-piac-burgundy px-4 py-2 text-sm font-bold text-white hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2">
              <Leaf className="h-4 w-4" aria-hidden="true" /> Termelők böngészése
            </button>
            <button type="button" onClick={() => navigate('/helyi-vallalkozasok')} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-piac-line bg-piac-ivory px-4 py-2 text-sm font-bold text-piac-burgundy hover:bg-[#f3e7cf] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2">
              <Store className="h-4 w-4" aria-hidden="true" /> Vállalkozások böngészése
            </button>
          </div>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((item) => {
            const href = item.kind === 'producer'
              ? `/producers/${item.slug || item.id}`
              : `/helyi-vallalkozasok/${item.slug || item.id}`;
            const Icon = item.kind === 'producer' ? Leaf : Store;
            return (
              <li key={`${item.kind}:${item.id}`} className="rounded-piac-lg border border-piac-line bg-piac-paper p-4 shadow-[0_10px_28px_rgba(90,60,30,0.07)]">
                <div className="flex items-start gap-3">
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt="" width={56} height={56} loading="lazy" decoding="async" className="h-14 w-14 shrink-0 rounded-2xl object-cover" />
                  ) : (
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-piac-burgundy/10 text-piac-burgundy">
                      <Icon className="h-6 w-6" aria-hidden="true" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => navigate(href)} className="block max-w-full truncate text-left text-base font-bold text-piac-graphite hover:text-piac-burgundy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy rounded-lg">
                      {item.name}
                    </button>
                    <p className="mt-0.5 text-xs font-semibold uppercase tracking-wide text-piac-burgundy">
                      {item.kind === 'producer' ? 'Termelő' : 'Vállalkozó'}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-piac-muted">
                      {item.location && (
                        <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-piac-burgundy" aria-hidden="true" />{item.location}</span>
                      )}
                      {item.avgRating > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                          {item.avgRating.toFixed(1).replace('.', ',')} ({item.reviewCount} értékelés)
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => navigate(href)} className="inline-flex min-h-[44px] items-center rounded-full bg-piac-burgundy px-4 py-2 text-sm font-bold text-white hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2">
                    Profil megnyitása
                  </button>
                  <FollowButton
                    targetType={item.kind}
                    targetId={item.id}
                    targetUserId={item.ownerId}
                    targetName={item.name}
                    onToggle={(following) => {
                      if (!following) {
                        setItems((prev) => {
                          const next = (prev ?? []).filter((x) => !(x.kind === item.kind && x.id === item.id));
                          onCountChange?.(next.length);
                          return next;
                        });
                      }
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
