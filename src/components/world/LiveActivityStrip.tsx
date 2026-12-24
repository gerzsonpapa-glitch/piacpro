import { motion } from 'framer-motion';
import { Activity, ShoppingBag, Gavel, Briefcase } from 'lucide-react';
import { useLiveWorldStats } from '../../hooks/useLiveWorldStats';
import { formatRelativeTime } from '../../lib/utils';

const TYPE_ICON = {
  listing: ShoppingBag,
  auction: Gavel,
  job: Briefcase,
  donation: Activity,
};

export default function LiveActivityStrip() {
  const { activity, stats } = useLiveWorldStats(45000);

  if (stats.loading && activity.length === 0) return null;

  return (
    <div className="world-live-strip relative z-20 overflow-hidden">
      <div className="w-full px-3 sm:px-4 lg:px-10 xl:px-14 2xl:px-20 py-2 lg:py-1 flex items-center gap-3">
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="world-live-dot w-2 h-2 rounded-full bg-[#7a1f2b]" />
          <span className="text-[10px] font-black uppercase tracking-wider text-[#7a1f2b]">Élő</span>
        </div>
        <div className="flex-1 overflow-x-auto scrollbar-none flex items-center gap-4 min-w-0">
          {activity.length > 0 ? (
            activity.map((item) => {
              const Icon = TYPE_ICON[item.type] ?? Activity;
              return (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex items-center gap-2 flex-shrink-0 text-[11px] text-[#6b5f52]"
                >
                  <Icon className="w-3 h-3 text-[#7a1f2b]" />
                  <span className="text-[#211d1a] max-w-[180px] truncate">{item.title}</span>
                  <span className="text-[#8a7a68]">{formatRelativeTime(item.at)}</span>
                </motion.div>
              );
            })
          ) : (
            <span className="text-[11px] text-[#6b5f52]">
              {stats.loading || stats.unavailable.listings ? '—' : stats.listings.toLocaleString('hu-HU')} hirdetés · {stats.loading || stats.unavailable.auctions ? '—' : stats.auctions} aukció · {stats.loading || stats.unavailable.jobs ? '—' : stats.jobs} állás
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
