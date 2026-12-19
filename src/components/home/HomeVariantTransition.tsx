import type { ReactNode } from 'react';
import type { HomeVariantId } from '../../lib/homeVariants';

/** Nincs belépő animáció: a főoldal azonnal, villogás és blur nélkül jelenik meg. */
export default function HomeVariantTransition({
  children,
}: {
  variant: HomeVariantId;
  children: ReactNode;
}) {
  return <>{children}</>;
}
