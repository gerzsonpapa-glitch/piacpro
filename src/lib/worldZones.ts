import type { ElementType } from 'react';
import {
  ShoppingBag, Gavel, Briefcase, Heart, Leaf, Users, Store, Shield,
} from 'lucide-react';

export type WorldZoneId =
  | 'marketplace'
  | 'auction'
  | 'jobs'
  | 'donations'
  | 'producers'
  | 'community'
  | 'business'
  | 'admin';

export interface WorldZone {
  id: WorldZoneId;
  emoji: string;
  label: string;
  title: string;
  subtitle: string;
  path: string;
  icon: ElementType;
  color: string;
  glow: string;
  border: string;
  bg: string;
  gradient: string;
  paths: string[];
  tier: 'primary' | 'secondary';
}

/** 🔥 1. szint — max 5 fő világ (fő navigáció) */
export const PRIMARY_WORLD_ZONES: WorldZone[] = [
  {
    id: 'marketplace',
    emoji: '',
    label: 'Hirdetések',
    title: 'Hirdetések',
    subtitle: 'Vásárlás és eladás',
    path: '/search',
    icon: ShoppingBag,
    color: '#7a1f2b',
    glow: 'rgba(122,31,43,0.28)',
    border: 'rgba(14,107,79,0.35)',
    bg: 'rgba(14,107,79,0.12)',
    gradient: 'linear-gradient(135deg, #fffdf8, #f7f1e7)',
    paths: ['/search', '/discover', '/favorites', '/listing', '/edit-listing', '/checkout'],
    tier: 'primary',
  },
  {
    id: 'auction',
    emoji: '',
    label: 'Aukciók',
    title: 'Aukciók',
    subtitle: 'Élő licitek',
    path: '/auctions',
    icon: Gavel,
    color: '#7a1f2b',
    glow: 'rgba(122,31,43,0.28)',
    border: 'rgba(122,31,43,0.30)',
    bg: 'rgba(122,31,43,0.08)',
    gradient: 'linear-gradient(135deg, #fffdf8, #f7f1e7)',
    paths: ['/auctions', '/auction', '/create-auction'],
    tier: 'primary',
  },
  {
    id: 'jobs',
    emoji: '',
    label: 'Állások',
    title: 'Állások',
    subtitle: 'Munka és jelentkezés',
    path: '/jobs',
    icon: Briefcase,
    color: '#7a1f2b',
    glow: 'rgba(122,31,43,0.28)',
    border: 'rgba(14,107,79,0.30)',
    bg: 'rgba(14,107,79,0.08)',
    gradient: 'linear-gradient(135deg, #fffdf8, #f7f1e7)',
    paths: ['/jobs', '/job'],
    tier: 'primary',
  },
  {
    id: 'community',
    emoji: '',
    label: 'Üzenetek',
    title: 'Üzenetek',
    subtitle: 'Beszélgetések',
    path: '/messages',
    icon: Users,
    color: '#7a1f2b',
    glow: 'rgba(122,31,43,0.28)',
    border: 'rgba(212,175,55,0.45)',
    bg: 'rgba(212,175,55,0.12)',
    gradient: 'linear-gradient(135deg, #fffdf8, #f7f1e7)',
    paths: ['/forum', '/messages', '/chat'],
    tier: 'primary',
  },
  {
    id: 'business',
    emoji: '',
    label: 'Vállalkozások',
    title: 'Vállalkozások',
    subtitle: 'Helyi cégek és termelők',
    path: '/helyi-vallalkozasok',
    icon: Store,
    color: '#5c1720',
    glow: 'rgba(92,23,32,0.25)',
    border: 'rgba(23,63,53,0.28)',
    bg: 'rgba(23,63,53,0.07)',
    gradient: 'linear-gradient(135deg, #fffdf8, #f7f1e7)',
    paths: ['/uzleti', '/helyi-vallalkozasok', '/shops', '/vallalkozasom', '/vallalkozas-regisztracio', '/producers/apply'],
    tier: 'primary',
  },
];

/** 🧩 2. szint — kibővített világok (rejtett, csak „További világok”) */
export const SECONDARY_WORLD_ZONES: WorldZone[] = [
  {
    id: 'donations',
    emoji: '',
    label: 'Adomány',
    title: 'Adományok',
    subtitle: 'Kampányok és támogatás',
    path: '/donations',
    icon: Heart,
    color: '#9b2226',
    glow: 'rgba(244,114,182,0.45)',
    border: 'rgba(244,114,182,0.35)',
    bg: 'rgba(244,114,182,0.12)',
    gradient: 'linear-gradient(135deg, rgba(244,114,182,0.14), rgba(251,191,36,0.08))',
    paths: ['/donations', '/offers'],
    tier: 'secondary',
  },
  {
    id: 'producers',
    emoji: '',
    label: 'Termelők',
    title: 'Termelők',
    subtitle: 'Friss helyi termék',
    path: '/producers',
    icon: Leaf,
    color: '#7a1f2b',
    glow: 'rgba(122,31,43,0.28)',
    border: 'rgba(74,222,128,0.35)',
    bg: 'rgba(74,222,128,0.12)',
    gradient: 'linear-gradient(135deg, rgba(74,222,128,0.14), rgba(34,197,94,0.08))',
    paths: ['/producers'],
    tier: 'secondary',
  },
];

export const ALL_WORLD_ZONES: WorldZone[] = [...PRIMARY_WORLD_ZONES, ...SECONDARY_WORLD_ZONES];

/** @deprecated use ALL_WORLD_ZONES */
export const WORLD_ZONES = ALL_WORLD_ZONES;

export const ADMIN_ZONE: WorldZone = {
  id: 'admin',
  emoji: '',
  label: 'Vezérlő',
  title: 'Vezérlőközpont',
  subtitle: 'Platform adminisztráció',
  path: '/admin',
  icon: Shield,
  color: '#7a1f2b',
  glow: 'rgba(122,31,43,0.28)',
  border: 'rgba(34,211,238,0.35)',
  bg: 'rgba(34,211,238,0.12)',
  gradient: 'linear-gradient(135deg, rgba(34,211,238,0.15), rgba(124,58,237,0.1))',
  paths: ['/admin'],
  tier: 'secondary',
};

export interface AIGuideOption {
  key: string;
  label: string;
  desc: string;
  path: string;
  zone: WorldZoneId;
  priority: number;
  hint?: string;
}

export const AI_GUIDE_OPTIONS: AIGuideOption[] = [
  { key: 'buy', label: 'Vásárlás', desc: 'Böngéssz a piac téren', path: '/search', zone: 'marketplace', priority: 1 },
  { key: 'sell', label: 'Eladás', desc: 'Hirdetés feladása', path: '/create', zone: 'marketplace', priority: 2 },
  { key: 'auction', label: 'Licit', desc: 'Aukciók arénája', path: '/auctions', zone: 'auction', priority: 3 },
  { key: 'jobs', label: 'Állás', desc: 'Munkalehetőségek', path: '/jobs', zone: 'jobs', priority: 4 },
  { key: 'community', label: 'Üzenetek', desc: 'Beszélgetések', path: '/messages', zone: 'community', priority: 5 },
  { key: 'business', label: 'Vállalkozások', desc: 'Helyi cégek és termelők', path: '/helyi-vallalkozasok', zone: 'business', priority: 6 },
  { key: 'producers', label: 'Termelők', desc: 'Helyi termelők piaca', path: '/producers', zone: 'producers', priority: 8, hint: 'Kibővített világ' },
];

const SKIP_ZONE_PATHS = ['/', '/login', '/register', '/onboarding', '/piac-ai', '/vedelem', '/rules', '/hogyan-mukodik'];

export function getZoneForPath(path: string): WorldZone | null {
  if (path === '/') return null;
  if (SKIP_ZONE_PATHS.includes(path)) return null;
  if (path.startsWith('/admin')) return ADMIN_ZONE;
  if (path.startsWith('/profile')) return null;
  for (const zone of ALL_WORLD_ZONES) {
    if (zone.paths.some((p) => path === p || path.startsWith(p + '/'))) return zone;
  }
  return null;
}

export function getZoneById(id: WorldZoneId): WorldZone | undefined {
  if (id === 'admin') return ADMIN_ZONE;
  return ALL_WORLD_ZONES.find((z) => z.id === id);
}

export function getLiveCountForZone(
  zone: WorldZone,
  stats: {
    listings: number;
    auctions: number;
    jobs: number;
    donations: number;
    producers: number;
    shops: number;
  },
): number {
  switch (zone.id) {
    case 'marketplace': return stats.listings;
    case 'auction': return stats.auctions;
    case 'jobs': return stats.jobs;
    case 'donations': return stats.donations;
    case 'producers': return stats.producers;
    case 'business': return stats.shops;
    default: return 0;
  }
}

const SECONDARY_QUARTER_IDS = ['adomany-kozpont', 'termelok-piaca'] as const;

export function splitQuarters<T extends { id: string }>(quarters: T[]): { primary: T[]; secondary: T[] } {
  return {
    primary: quarters.filter((q) => !SECONDARY_QUARTER_IDS.includes(q.id as typeof SECONDARY_QUARTER_IDS[number])),
    secondary: quarters.filter((q) => SECONDARY_QUARTER_IDS.includes(q.id as typeof SECONDARY_QUARTER_IDS[number])),
  };
}

export function isPrimaryZonePath(path: string): boolean {
  return PRIMARY_WORLD_ZONES.some((z) => z.path === path || z.paths.some((p) => path.startsWith(p)));
}
