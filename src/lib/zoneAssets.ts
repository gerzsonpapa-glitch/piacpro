import type { WorldZoneId } from './worldZones';
import { DEFAULT_ARTWORK } from './defaultArtwork';

export type ZoneAssetId = WorldZoneId | 'hub' | 'messages' | 'piac-ai';

export type ZoneMotionKind = 'static' | 'loop-webp' | 'loop-gif' | 'loop-video' | 'css-ambient';

export interface ZoneAsset {
  id: ZoneAssetId;
  label: string;
  /** Statikus háttér (fallback) */
  static: { jpg: string; webp: string };
  /** Animált loop — S&F-szerű élő képernyő */
  loop?: {
    webp?: string;
    gif?: string;
    mp4?: string;
  };
  motion: ZoneMotionKind;
  objectPosition?: string;
  /** Extra CSS filter a zóna hangulatához */
  filter?: string;
  /** S&F-szerű pulzáló fény szín */
  ambientColor?: string;
}

// Hosszú cache mellett a zónaképek verziózott URL-t kapnak: kép
// cseréjekor ezt a verziót kell növelni (a cityMapBuildings /
// homeBuildingLayouts / CityMapView literáljai is ugyanezt használják).
export const ZONE_ASSET_VERSION = '20261222v1';
const Z = (id: ZoneAssetId) => `${DEFAULT_ARTWORK[id]}?v=${ZONE_ASSET_VERSION}`;

/**
 * PiacPro oldal-alapképek — egységes elefántcsont/grafit/bordó SVG-k,
 * oldalhoz illő ikonnal és magyar mintára utaló rombuszokkal.
 * Régi kék/neon/fantasy zónakép nem kerülhet vissza a felületre.
 */
export const ZONE_ASSETS: Record<ZoneAssetId, ZoneAsset> = {
  hub: {
    id: 'hub',
    label: 'PiacPro',
    static: { jpg: Z('hub'), webp: Z('hub') },
    motion: 'static',
    objectPosition: 'center center',
    ambientColor: '#7a1f2b',
  },
  marketplace: {
    id: 'marketplace',
    label: 'Hirdetések',
    static: { jpg: Z('marketplace'), webp: Z('marketplace') },
    motion: 'static',
    objectPosition: 'center 40%',
    ambientColor: '#7a1f2b',
  },
  auction: {
    id: 'auction',
    label: 'Aukciók',
    static: { jpg: Z('auction'), webp: Z('auction') },
    motion: 'static',
    objectPosition: 'center 45%',
    ambientColor: '#7a1f2b',
  },
  jobs: {
    id: 'jobs',
    label: 'Állások',
    static: { jpg: Z('jobs'), webp: Z('jobs') },
    motion: 'static',
    objectPosition: 'center 35%',
    ambientColor: '#7a1f2b',
  },
  community: {
    id: 'community',
    label: 'Közösség',
    static: { jpg: Z('community'), webp: Z('community') },
    motion: 'static',
    objectPosition: 'center 42%',
    ambientColor: '#7a1f2b',
  },
  business: {
    id: 'business',
    label: 'Helyi vállalkozások',
    static: { jpg: Z('business'), webp: Z('business') },
    motion: 'static',
    objectPosition: 'center 38%',
    ambientColor: '#7a1f2b',
  },
  donations: {
    id: 'donations',
    label: 'Segítség',
    static: { jpg: Z('donations'), webp: Z('donations') },
    motion: 'static',
    objectPosition: 'center 40%',
    ambientColor: '#7a1f2b',
  },
  producers: {
    id: 'producers',
    label: 'Termelők',
    static: { jpg: Z('producers'), webp: Z('producers') },
    motion: 'static',
    objectPosition: 'center 45%',
    ambientColor: '#7a1f2b',
  },
  admin: {
    id: 'admin',
    label: 'Webadmin',
    static: { jpg: Z('admin'), webp: Z('admin') },
    motion: 'static',
    objectPosition: 'center 50%',
    ambientColor: '#7a1f2b',
  },
  messages: {
    id: 'messages',
    label: 'Üzenetek',
    static: { jpg: Z('messages'), webp: Z('messages') },
    motion: 'static',
    objectPosition: 'center 40%',
    ambientColor: '#7a1f2b',
  },
  'piac-ai': {
    id: 'piac-ai',
    label: 'AI írássegítés',
    static: { jpg: Z('piac-ai'), webp: Z('piac-ai') },
    motion: 'static',
    objectPosition: 'center 42%',
    ambientColor: '#7a1f2b',
  },
};

export function getZoneAsset(id: ZoneAssetId): ZoneAsset {
  return ZONE_ASSETS[id];
}

export function getZoneAssetForPath(path: string): ZoneAsset | null {
  if (path === '/login' || path === '/register') return null;
  if (path === '/') return ZONE_ASSETS.hub;
  if (path.startsWith('/piac-ai') || path.startsWith('/ai-assistant')) return ZONE_ASSETS['piac-ai'];
  if (path.startsWith('/messages')) return ZONE_ASSETS.messages;
  if (path.startsWith('/admin')) return ZONE_ASSETS.admin;
  if (path.startsWith('/auctions') || path.startsWith('/auction') || path.startsWith('/create-auction')) {
    return ZONE_ASSETS.auction;
  }
  if (path.startsWith('/jobs') || path.startsWith('/job') || path.startsWith('/create-job')) {
    return ZONE_ASSETS.jobs;
  }
  if (path.startsWith('/forum') || path.startsWith('/rules')) return ZONE_ASSETS.community;
  if (path.startsWith('/donations') || path.startsWith('/offers') || path.startsWith('/create-donation')) {
    return ZONE_ASSETS.donations;
  }
  if (path.startsWith('/producers')) return ZONE_ASSETS.producers;
  if (
    path.startsWith('/helyi-vallalkozasok') ||
    path.startsWith('/shops') ||
    path.startsWith('/shop/') ||
    path.startsWith('/my-shop') ||
    path.startsWith('/vallalkozas') ||
    path.startsWith('/business')
  ) {
    return ZONE_ASSETS.business;
  }
  if (
    path.startsWith('/search') ||
    path.startsWith('/discover') ||
    path.startsWith('/favorites') ||
    path.startsWith('/create') ||
    path.startsWith('/listing') ||
    path.startsWith('/edit-listing') ||
    path.startsWith('/checkout')
  ) {
    return ZONE_ASSETS.marketplace;
  }
  if (path.startsWith('/profile') || path.startsWith('/vedelem')) return ZONE_ASSETS.hub;
  return ZONE_ASSETS.hub;
}

export function getZoneAssetFromWorldZoneId(id: WorldZoneId): ZoneAsset {
  return ZONE_ASSETS[id];
}

/** Hub / főváros kép URL (site customization fallbackkel) */
export const HUB_STATIC = ZONE_ASSETS.hub.static;
