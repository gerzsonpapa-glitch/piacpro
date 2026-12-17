import { motion, AnimatePresence } from 'framer-motion';
import { X, Layers } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { SECONDARY_WORLD_ZONES, getLiveCountForZone } from '../../lib/worldZones';
import { useLiveWorldStats } from '../../hooks/useLiveWorldStats';
import ZonePortalCard from './ZonePortalCard';

export default function SecondaryWorldsSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { navigate } = useRouter();
  const { stats } = useLiveWorldStats();

  function go(path: string) {
    navigate(path);
    onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[85] bg-black/55 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="world-secondary-sheet fixed inset-x-0 bottom-0 z-[86] rounded-t-3xl max-h-[min(70vh,480px)] flex flex-col"
          >
            <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-[#e3d5bd]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#fffdf8] border border-[#e3d5bd]">
                  <Layers className="w-4 h-4 text-[#8a6d3b]" />
                </div>
                <div>
                  <p className="text-sm font-black text-[#211d1a]">További lehetőségek</p>
                  <p className="text-[10px] text-[#6b5f52]">Helyi termelők és további oldalak</p>
                </div>
              </div>
              <button aria-label="Bezárás" type="button" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-xl text-[#6b5f52]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto flex-1">
              {SECONDARY_WORLD_ZONES.filter((z) => z.id !== 'donations').map((zone, i) => (
                <ZonePortalCard
                  key={zone.id}
                  zone={zone}
                  count={getLiveCountForZone(zone, stats)}
                  loading={stats.loading}
                  compact
                  index={i}
                  onClick={() => go(zone.path)}
                />
              ))}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
