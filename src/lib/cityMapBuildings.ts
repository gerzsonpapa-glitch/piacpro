import type { ElementType } from 'react';
import {
  ShoppingBag, Gavel, Briefcase, Users, Store, Heart, Leaf, Award, HandHeart, Shield,
} from 'lucide-react';
import { WORLD_BACKGROUND_4K } from './siteCustomization';
import type { CityMapHotspotOverride, CityMapDefaults, CityCardStyle, CityPinSize, CityPinVariant } from './cityMapPages';
import { DEFAULT_CITY_MAP_DEFAULTS } from './cityMapPages';
import { resolveCityIcon } from './cityMapIcons';
import { colorGlow } from './cityMapCardStyles';
import { HUB_HOTSPOT_DEFAULTS } from './hubHotspotsDefaults';
import { canonicalAppPath, isDeadModulePath } from './routes';

export interface CityBuilding {
  id: string;
  label: string;
  sublabel: string;
  path: string;
  icon: ElementType;
  color: string;
  glow: string;
  top: string;
  left: string;
  /** Pozíció a hub képen belül (0–100%), object-fit: contain igazításhoz */
  imageTop?: string;
  imageLeft?: string;
  tier: 'primary' | 'secondary' | 'system';
  countKey?: 'listing' | 'auction' | 'job' | 'donations' | 'producers' | 'shops';
  iconId?: string;
  cardStyle?: CityCardStyle;
  pinSize?: CityPinSize;
  pinVariant?: CityPinVariant;
  /** Finom skála 0.5–2.0 */
  pinScale?: number;
  showLabel?: boolean;
}

export interface CityQuickPin {
  id: string;
  label: string;
  path: string;
  icon: ElementType;
  color: string;
  top: string;
  left: string;
}

/**
 * PiacPro digitális város — épületek a Főtér körül.
 * v2 koncepció: prémium, letisztult, nem cyberpunk.
 */
export const CITY_BUILDINGS: CityBuilding[] = applyHubDefaults([
  {
    id: 'piac-ter',
    label: 'Hirdetések',
    sublabel: 'Böngéssz és vásárolj · Apróhirdetés',
    path: '/search',
    icon: ShoppingBag,
    iconId: 'shopping',
    color: '#0e6b4f',
    glow: colorGlow('#0e6b4f', 0.5),
    top: '36%',
    left: '11%',
    imageTop: '60%',
    imageLeft: '10%',
    tier: 'primary',
    countKey: 'listing',
    cardStyle: 'glass',
  },
  {
    id: 'munka',
    label: 'Állások',
    sublabel: 'Jelentkezz vagy adj fel állást',
    path: '/jobs',
    icon: Briefcase,
    iconId: 'briefcase',
    color: '#3B82F6',
    glow: colorGlow('#3B82F6', 0.5),
    top: '20%',
    left: '76%',
    imageTop: '34%',
    imageLeft: '72%',
    tier: 'primary',
    countKey: 'job',
    cardStyle: 'glass',
  },
  {
    id: 'licit',
    label: 'Aukciók',
    sublabel: 'Licitelj online · Élő aukciók',
    path: '/auctions',
    icon: Gavel,
    iconId: 'gavel',
    color: '#8B5CF6',
    glow: colorGlow('#8B5CF6', 0.5),
    top: '74%',
    left: '14%',
    imageTop: '36%',
    imageLeft: '20%',
    tier: 'primary',
    countKey: 'auction',
    cardStyle: 'glass',
  },
  {
    id: 'termelok',
    label: 'Termelők',
    sublabel: 'Friss helyi termék · Rendelés üzenetben',
    path: '/producers',
    icon: Leaf,
    iconId: 'leaf',
    color: '#4ADE80',
    glow: colorGlow('#4ADE80', 0.5),
    top: '82%',
    left: '48%',
    imageTop: '48%',
    imageLeft: '91%',
    tier: 'primary',
    countKey: 'producers',
    cardStyle: 'glass',
  },
  {
    id: 'boltok',
    // A bolt modul nem élő: a pin az élő helyi vállalkozásokra mutat,
    // és azt is ígéri, ami ott van.
    label: 'Helyi vállalkozások',
    sublabel: 'Boltok és szolgáltatók · Érdeklődés üzenetben',
    path: '/helyi-vallalkozasok',
    icon: Store,
    iconId: 'store',
    color: '#F97316',
    glow: colorGlow('#F97316', 0.5),
    top: '26%',
    left: '88%',
    imageTop: '58%',
    imageLeft: '83%',
    tier: 'primary',
    cardStyle: 'glass',
  },
  {
    id: 'kozossegi',
    // A fórum nem élő: a pin az élő ötletfalra mutat, őszinte címkével.
    label: 'Ötletfal',
    sublabel: 'Ötletek és hibajelzések · Közösség',
    path: '/otletfal',
    icon: Users,
    iconId: 'users',
    color: '#35a37c',
    glow: colorGlow('#35a37c', 0.5),
    top: '56%',
    left: '87%',
    imageTop: '40%',
    imageLeft: '58%',
    tier: 'primary',
    cardStyle: 'glass',
  },
  {
    id: 'segitsegkozpont',
    label: 'Felajánlások',
    sublabel: 'Ingyenes segítség · Ajánlatok',
    path: '/donations',
    icon: HandHeart,
    iconId: 'handheart',
    color: '#60A5FA',
    glow: colorGlow('#60A5FA', 0.5),
    top: '48%',
    left: '8%',
    imageTop: '44%',
    imageLeft: '30%',
    tier: 'secondary',
    cardStyle: 'minimal',
  },
  {
    id: 'templom-adomany',
    label: 'Adomány',
    sublabel: 'Kampányok · Támogatás',
    path: '/donations/create',
    icon: Heart,
    iconId: 'heart',
    color: '#d4af37',
    glow: colorGlow('#d4af37', 0.5),
    top: '64%',
    left: '32%',
    imageTop: '52%',
    imageLeft: '42%',
    tier: 'secondary',
    countKey: 'donations',
    cardStyle: 'glass',
  },
  {
    id: 'hirnev-torony',
    label: 'Hírnév Torony',
    sublabel: 'Rang · Jelvény · Megbízhatóság',
    path: '/rules',
    icon: Award,
    iconId: 'award',
    color: '#F59E0B',
    glow: colorGlow('#F59E0B', 0.5),
    top: '10%',
    left: '48%',
    imageTop: '20%',
    imageLeft: '49%',
    tier: 'system',
    cardStyle: 'minimal',
  },
  {
    id: 'vedelem',
    label: 'Védelem',
    sublabel: 'Pénzügyi tanácsadás · Biztosítás',
    path: '/vedelem',
    icon: Shield,
    iconId: 'shield',
    color: '#6366F1',
    glow: colorGlow('#6366F1', 0.5),
    top: '30%',
    left: '38%',
    imageTop: '28%',
    imageLeft: '38%',
    tier: 'secondary',
    cardStyle: 'minimal',
    pinSize: 'xs',
    pinVariant: 'icon-card',
  },
]);

function applyHubDefaults(buildings: CityBuilding[]): CityBuilding[] {
  return buildings.map((b) => {
    const d = HUB_HOTSPOT_DEFAULTS[b.id];
    if (!d) return b;
    return {
      ...b,
      imageTop: d.imageTop,
      imageLeft: d.imageLeft,
      pinSize: d.pinSize ?? b.pinSize,
      pinVariant: d.pinVariant ?? b.pinVariant ?? 'icon-card',
      pinScale: d.pinScale ?? b.pinScale,
    };
  });
}

export function mergeCityBuildingPreview(
  building: CityBuilding,
  patch: CityMapHotspotOverride,
): CityBuilding {
  // Mentett régi felülírás se vigyen halott bolt/fórum/AI oldalra:
  // ilyenkor a címke is az alapértelmezett őszinte címke marad.
  const dead = Boolean(patch.path && isDeadModulePath(patch.path));
  return {
    ...building,
    ...(!dead && patch.label !== undefined && { label: patch.label }),
    ...(!dead && patch.sublabel !== undefined && { sublabel: patch.sublabel }),
    ...(patch.path && { path: canonicalAppPath(patch.path) }),
    ...(patch.top && { top: patch.top }),
    ...(patch.left && { left: patch.left }),
    ...(patch.imageTop && { imageTop: patch.imageTop }),
    ...(patch.imageLeft && { imageLeft: patch.imageLeft }),
    ...(patch.color && { color: patch.color, glow: colorGlow(patch.color, 0.55) }),
    ...(patch.iconId && { iconId: patch.iconId, icon: resolveCityIcon(patch.iconId, building.icon) }),
    ...(patch.cardStyle && { cardStyle: patch.cardStyle }),
    ...(patch.pinSize && { pinSize: patch.pinSize }),
    ...(patch.pinVariant && { pinVariant: patch.pinVariant }),
    ...(patch.pinScale !== undefined && { pinScale: patch.pinScale }),
    ...(patch.showLabel !== undefined && { showLabel: patch.showLabel }),
  };
}

/** Site-wide pin/kártya alapértékek + egyedi hotspot felülírások. */
export function buildCityMapBuildings(
  overrides: CityMapHotspotOverride[],
  defaults?: CityMapDefaults | null,
): CityBuilding[] {
  const d = { ...DEFAULT_CITY_MAP_DEFAULTS, ...(defaults ?? {}) };
  const base = CITY_BUILDINGS.map((b) => ({
    ...b,
    pinSize: d.pinSize,
    pinVariant: d.pinVariant,
    cardStyle: d.cardStyle,
    pinScale: d.pinScale ?? 1,
    showLabel: d.showLabel ?? true,
  }));
  return applyCityMapOverrides(base, overrides);
}

export function applyCityMapOverrides(
  base: CityBuilding[],
  overrides: CityMapHotspotOverride[],
): CityBuilding[] {
  const byId = new Map(overrides.map((o) => [o.id, o]));
  const merged = base
    .map((b) => {
      const o = byId.get(b.id);
      if (o?.hidden) return null;
      if (!o) return b;
      const dead = Boolean(o.path && isDeadModulePath(o.path));
      return {
        ...b,
        ...(!dead && o.label && { label: o.label }),
        ...(!dead && o.sublabel && { sublabel: o.sublabel }),
        ...(o.path && { path: canonicalAppPath(o.path) }),
        ...(o.top && { top: o.top }),
        ...(o.left && { left: o.left }),
        ...(o.color && { color: o.color, glow: colorGlow(o.color, 0.55) }),
        ...(o.iconId && { iconId: o.iconId, icon: resolveCityIcon(o.iconId, b.icon) }),
        ...(o.cardStyle ? { cardStyle: o.cardStyle } : {}),
        ...(o.imageTop && { imageTop: o.imageTop }),
        ...(o.imageLeft && { imageLeft: o.imageLeft }),
        ...(o.pinSize && { pinSize: o.pinSize }),
        ...(o.pinVariant && { pinVariant: o.pinVariant }),
        ...(o.pinScale !== undefined && { pinScale: o.pinScale }),
        ...(o.showLabel !== undefined && { showLabel: o.showLabel }),
      };
    })
    .filter((b): b is CityBuilding => b !== null);

  for (const o of overrides) {
    if (o.hidden) continue;
    if (merged.some((b) => b.id === o.id)) continue;
    if (!o.top || !o.left || !o.path) continue;
    const dead = isDeadModulePath(o.path);
    merged.push({
      id: o.id,
      label: dead ? 'PiacPro' : (o.label || 'Új épület'),
      sublabel: dead ? 'Élő oldal megnyitása' : (o.sublabel || o.path),
      path: canonicalAppPath(o.path),
      icon: resolveCityIcon(o.iconId, Store),
      iconId: o.iconId,
      cardStyle: o.cardStyle || 'glass',
      color: o.color || '#0e6b4f',
      glow: colorGlow(o.color || '#0e6b4f', 0.55),
      top: o.top,
      left: o.left,
      tier: 'secondary',
    });
  }
  return merged;
}

export const CITY_QUICK_PINS: CityQuickPin[] = [];
export const CITY_MAP_IMAGE = WORLD_BACKGROUND_4K;

export const ZONE_SCENE_IMAGES: Record<string, { src: string; webp: string; position: string }> = {
  marketplace: { src: '/placeholders/marketplace.svg?v=20261222v1', webp: '/placeholders/marketplace.svg?v=20261222v1', position: 'center 40%' },
  auction: { src: '/placeholders/auction.svg?v=20261222v1', webp: '/placeholders/auction.svg?v=20261222v1', position: 'center 45%' },
  jobs: { src: '/placeholders/jobs.svg?v=20261222v1', webp: '/placeholders/jobs.svg?v=20261222v1', position: 'center 35%' },
  community: { src: '/placeholders/community.svg?v=20261222v1', webp: '/placeholders/community.svg?v=20261222v1', position: 'center 42%' },
  business: { src: '/placeholders/business.svg?v=20261222v1', webp: '/placeholders/business.svg?v=20261222v1', position: 'center 38%' },
  donations: { src: '/placeholders/donations.svg?v=20261222v1', webp: '/placeholders/donations.svg?v=20261222v1', position: 'center 40%' },
  producers: { src: '/placeholders/producers.svg?v=20261222v1', webp: '/placeholders/producers.svg?v=20261222v1', position: 'center 45%' },
  admin: { src: '/placeholders/admin.svg?v=20261222v1', webp: '/placeholders/admin.svg?v=20261222v1', position: 'center 50%' },
};
