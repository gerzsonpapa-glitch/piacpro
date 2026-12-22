import {
  Briefcase, Building2, Car, Code2, Gavel, GraduationCap, Hammer, HeartHandshake,
  Leaf, MessageCircle, Package, Shield, ShoppingBag, Sparkles, Store, Stethoscope,
  Truck, UtensilsCrossed, Wrench, type LucideIcon,
} from 'lucide-react';
import type { DefaultArtworkId } from '../lib/defaultArtwork';

const PAGE_ICONS: Record<DefaultArtworkId, LucideIcon> = {
  hub: Store,
  marketplace: ShoppingBag,
  auction: Gavel,
  jobs: Briefcase,
  jobsWide: Briefcase,
  community: HeartHandshake,
  business: Building2,
  donations: HeartHandshake,
  producers: Leaf,
  admin: Shield,
  messages: MessageCircle,
  'piac-ai': Sparkles,
};

const PAGE_LABELS: Record<DefaultArtworkId, string> = {
  hub: 'PiacPro',
  marketplace: 'Hirdetések',
  auction: 'Aukciók',
  jobs: 'Állások',
  jobsWide: 'Állások',
  community: 'Közösség',
  business: 'Helyi vállalkozások',
  donations: 'Segítség',
  producers: 'Termelők',
  admin: 'Webadmin',
  messages: 'Üzenetek',
  'piac-ai': 'AI írássegítés',
};

function jobCategoryIcon(category: string): LucideIcon {
  const c = category.toLocaleLowerCase('hu-HU');
  if (/targonca|raktár|komissió|csomagol|rakodó|logisztika/.test(c)) return Package;
  if (/sofőr|futár|postás|költöztető|szállítás/.test(c)) return Truck;
  if (/autó|kamion|busz|taxi/.test(c)) return Car;
  if (/bolti|pénztáros|árufeltöltő|üzlet|kereskedelmi|értékesítő|benzinkutas/.test(c)) return Store;
  if (/pincér|szakács|cukrász|konyhai|mosogató|barista|éttermi|recepciós|idegenvezető/.test(c)) return UtensilsCrossed;
  if (/kőműves|segédmunkás|villany|vízvezeték|festő|burkoló|ács|asztalos|lakatos|bádogos|üveges|darus|klíma|épületgépész/.test(c)) return Hammer;
  if (/gyári|hegesztő|cnc|autószerelő|karbantartó|elektroműszerész|minőség|műszakvezető|nyomdai|varrónő|élelmiszeripari/.test(c)) return Wrench;
  if (/mezőgazdasági|traktor|állat|kertész|erdészeti|szőlész|borász/.test(c)) return Leaf;
  if (/szoftver|rendszergazda|webfejlesztő|helpdesk|adatelemző|szoftvertesztelő|ux|ui/.test(c)) return Code2;
  if (/ápoló|orvos|szociális|gyógytornász|gyógyszerész|fogorvos|pszichológus|gondozó/.test(c)) return Stethoscope;
  if (/tanár|óvónő|nevelő|edző|nyelvtanár/.test(c)) return GraduationCap;
  if (/biztonsági|tűzoltó|mentős/.test(c)) return Shield;
  return Briefcase;
}

/** Egységes, oldalhoz illő PiacPro alapkép: elefántcsont háttér, bordó
 *  ikon, magyar mintára utaló rombuszok. Valós felhasználói kép helyett
 *  csak akkor jelenik meg, ha nincs feltöltött kép. */
export default function PageArtwork({
  variant,
  label,
  initials,
  className = '',
  compact = false,
}: {
  variant: DefaultArtworkId;
  label?: string;
  initials?: string;
  className?: string;
  compact?: boolean;
}) {
  const Icon = variant === 'jobs' && label ? jobCategoryIcon(label) : PAGE_ICONS[variant];
  const text = label?.trim() || PAGE_LABELS[variant];
  return (
    <div
      aria-hidden="true"
      data-default-artwork={variant}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-[#f7f1e7] ${className}`}
      style={{ backgroundImage: 'radial-gradient(circle at 78% 18%, rgba(122,31,43,.10), transparent 34%), linear-gradient(135deg,#fffdf8 0%,#f7f1e7 58%,#eadfc8 100%)' }}
    >
      <div className="absolute inset-x-0 top-2 flex justify-center gap-3 text-[#7a1f2b]/45">
        {Array.from({ length: 9 }).map((_, i) => (
          <span key={i} className="block h-2 w-2 rotate-45 border border-current" />
        ))}
      </div>
      <div className="relative flex flex-col items-center gap-2 px-4 text-center">
        <span className={`flex items-center justify-center rounded-full border border-[#c9b896] bg-[#fffdf8]/90 text-[#7a1f2b] shadow-sm ${compact ? 'h-14 w-14' : 'h-20 w-20'}`}>
          <Icon className={compact ? 'h-7 w-7' : 'h-10 w-10'} strokeWidth={1.7} />
        </span>
        {!compact && <span className="max-w-full truncate text-sm font-bold text-[#211d1a]">{text}</span>}
        {initials && (
          <span className="absolute -right-3 -top-3 flex h-9 min-w-9 items-center justify-center rounded-xl border-2 border-white bg-[#7a1f2b] px-1 text-xs font-bold text-white shadow">
            {initials}
          </span>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-2 flex justify-center gap-3 text-[#7a1f2b]/35">
        {Array.from({ length: 9 }).map((_, i) => (
          <span key={i} className="block h-2 w-2 rotate-45 border border-current" />
        ))}
      </div>
    </div>
  );
}
