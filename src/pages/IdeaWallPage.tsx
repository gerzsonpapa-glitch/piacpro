import { useEffect, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import PiacLogo from '../components/PiacLogo';
import { supabase } from '../lib/supabase';

type Idea = { id: string; message: string; status: string; votes: number; created_at: string };

const STATUS_LABEL: Record<string, string> = {
  planned: 'Tervezve',
  done: 'Elkészült',
  reviewing: 'Vizsgáljuk',
};

export default function IdeaWallPage() {
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    supabase
      .from('feedback')
      .select('id,message,status,votes,created_at')
      .eq('type', 'idea')
      .in('status', ['reviewing', 'planned', 'done'])
      .order('votes', { ascending: false })
      .limit(50)
      .then(({ data, error: fetchError }) => {
        setError(Boolean(fetchError));
        setIdeas((data as Idea[]) || []);
        setLoading(false);
      });
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-5">
        <h1 className="flex items-center gap-3 font-serif text-2xl font-bold text-[#211d1a]"><PiacLogo variant="icon" alt="" className="h-10 w-10 rounded-xl object-cover border border-[#e3d5bd]" /> Ötletfal</h1>
        <p className="mt-2 text-sm text-[#6b5f52]">Itt láthatod, milyen ötleteket vizsgálunk, tervezünk vagy készítettünk el. Új ötletet a „Hiba vagy ötlet?” gombbal küldhetsz.</p>
      </header>
      {loading ? <p className="text-[#6b5f52]">Betöltés…</p> : error ? (
        <div className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]">Az ötletek most nem tölthetők be. Próbáld újra később.</div>
      ) : ideas.length === 0 ? (
        <div className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]">Még nincs jóváhagyott ötlet. Küldj egyet a „Hiba vagy ötlet?” gombbal!</div>
      ) : ideas.map((idea) => (
        <article key={idea.id} className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[#211d1a]">{idea.message}</p>
            <span className="shrink-0 rounded-full border border-[#7a1f2b]/40 px-2 py-1 text-xs font-bold text-[#7a1f2b]">{STATUS_LABEL[idea.status] || idea.status}</span>
          </div>
        </article>
      ))}
    </div>
  );
}
