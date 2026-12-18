import { Suspense } from 'react';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import HomeVariantTransition from '../components/home/HomeVariantTransition';
import {
  normalizeHomeVariant,
  isBuildingSceneVariant,
  type HomeVariantId,
} from '../lib/homeVariants';
import HomePageClean from './home/HomePageClean';
const HomePageFantasy = lazyWithRetry(() => import('./home/HomePageFantasy'));
const HomePageImmersive = lazyWithRetry(() => import('./home/HomePageImmersive'));

function renderHomeVariant(variant: HomeVariantId) {
  if (variant === 'city') return <HomePageClean />;
  if (variant === 'fantasy') return <HomePageFantasy />;
  if (isBuildingSceneVariant(variant)) return <HomePageImmersive variant={variant} />;
  return <HomePageClean />;
}

/** `/` — fejlesztői konfig alapján 8 különböző kezdőlap skin. */
export default function HomePage() {
  const { config } = useSiteCustomization();
  const variant = normalizeHomeVariant(config.home?.variant);

  return (
    <HomeVariantTransition variant={variant}>
      <Suspense fallback={<HomePageClean />}>{renderHomeVariant(variant)}</Suspense>
    </HomeVariantTransition>
  );
}
