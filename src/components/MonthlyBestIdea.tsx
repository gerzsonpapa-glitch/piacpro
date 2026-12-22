import { useEffect, useState } from 'react';
import { Lightbulb, Trophy } from 'lucide-react';
import { loadIdeas, monthlyBestIdea, type Idea } from '../lib/ideaWall';
import { useRouter } from '../lib/router';

/** Főoldali kis blokk: a hónap legtöbb szavazatot kapott ötlete, valós adatból. */
export default function MonthlyBestIdea() {
  const { navigate } = useRouter();
  const [idea, setIdea] = useState<Idea | null>(null);

  useEffect(() => {
    let alive = true;
    loadIdeas(null)
      .then(({ ideas }) => { if (alive) setIdea(monthlyBestIdea(ideas)); })
      .catch(() => { if (alive) setIdea(null); });
    return () => { alive = false; };
  }, []);

  if (!idea) return null;
  return (
    <section className="w-full px-4 pb-4 pt-6 sm:px-6 lg:px-10 xl:px-14 2xl:px-20" aria-label="Havi legjobb ötlet">
      <div className="flex flex-col gap-3 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 sm:flex-row sm:items-center">
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#7a1f2b]/10 text-[#7a1f2b]">
          <Trophy aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-[#7a1f2b]">A hónap legtöbb szavazatot kapott ötlete · {idea.votes} szavazat</p>
          <p className="mt-1 break-words font-serif text-lg font-bold text-[#211d1a]">{idea.message}</p>
        </div>
        <button type="button" onClick={() => navigate('/otletfal')}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#7a1f2b] px-5 py-2.5 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
          <Lightbulb aria-hidden="true" className="h-4 w-4" /> Ötletfal
        </button>
      </div>
    </section>
  );
}
