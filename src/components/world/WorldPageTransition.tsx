import type { ReactNode } from 'react';

/** Nincs oldalváltó fade/slide: tartalom azonnal és stabilan jelenik meg. */
export default function WorldPageTransition({ children }: { path: string; children: ReactNode }) {
  return <div className="world-page-transition">{children}</div>;
}
