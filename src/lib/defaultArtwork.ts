export const DEFAULT_ARTWORK = {
  hub: '/placeholders/hub.svg',
  marketplace: '/placeholders/marketplace.svg',
  auction: '/placeholders/auction.svg',
  jobs: '/placeholders/jobs.svg',
  jobsWide: '/placeholders/jobs-wide.svg',
  community: '/placeholders/community.svg',
  business: '/placeholders/business.svg',
  donations: '/placeholders/donations.svg',
  producers: '/placeholders/producers.svg',
  admin: '/placeholders/admin.svg',
  messages: '/placeholders/messages.svg',
  'piac-ai': '/placeholders/piac-ai.svg',
} as const;

export type DefaultArtworkId = keyof typeof DEFAULT_ARTWORK;

/** Régi, előző weboldalból maradt zónakép-e az URL? Mentett konfigból és
 *  régi adatból sem jelenhet meg újra a felületen. Az új állás-hero SVG
 *  nem tartozik ide. */
export function isLegacyZoneImage(url: string | null | undefined): boolean {
  if (!url) return false;
  const base = url.split('?')[0].toLowerCase();
  return /\/zones\/[a-z-]+\.(?:jpg|jpeg|png|webp|gif)$/.test(base)
    || /piacpro-(?:world|isometric)-/.test(base);
}
