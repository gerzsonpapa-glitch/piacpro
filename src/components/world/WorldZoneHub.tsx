import { Layers } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { PRIMARY_WORLD_ZONES, getLiveCountForZone } from '../../lib/worldZones';
import { useLiveWorldStats } from '../../hooks/useLiveWorldStats';
import ZonePortalCard from './ZonePortalCard';

export default function WorldZoneHub({
  onNavigate,
  onOpenSecondary,
}: {
  onNavigate?: () => void;
  onOpenSecondary?: () => void;
}) {
  const { navigate } = useRouter();
  const { stats } = useLiveWorldStats();

  function go(path: string) {
    navigate(path);
    onNavigate?.();
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-black tracking-[0.2em] uppercase text-[#7a1f2b]">Fő lehetőségek</p>
        <p className="text-xs text-[#6b5f52] mt-1 leading-relaxed">Kattints, és indulj</p>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {PRIMARY_WORLD_ZONES.map((zone, i) => (
          <ZonePortalCard
            key={zone.id}
            zone={zone}
            count={getLiveCountForZone(zone, stats)}
            loading={stats.loading}
            index={i}
            onClick={() => go(zone.path)}
          />
        ))}
      </div>

      <button
        type="button"
        onClick={() => onOpenSecondary?.()}
        className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-sm font-semibold text-[#211d1a] bg-[#fffdf8] border border-[#e3d5bd]"
      >
        <Layers className="w-4 h-4 text-[#8a6d3b]" />
        További lehetőségek
      </button>
    </div>
  );
}
