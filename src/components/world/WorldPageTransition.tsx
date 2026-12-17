import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

// Szándékosan nincs AnimatePresence mode="wait": nyitott menüből / alsó
// navigációval lépve az exit-animáció üres vagy régi tartalmat hagyhatott
// a képernyőn, amit csak újratöltés javított. Csak belépő animáció van.
export default function WorldPageTransition({ path, children }: { path: string; children: ReactNode }) {
  return (
    <motion.div
      key={path}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="world-page-transition"
    >
      {children}
    </motion.div>
  );
}
