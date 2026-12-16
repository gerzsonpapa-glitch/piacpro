import { useEffect, useState } from 'react';
import { Lightbulb, ThumbsUp } from 'lucide-react';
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

  useEffect(() => {
    supabase
      .from('feedback')
      .select('id,message,status,votes,created_at')
      .eq('type', 'idea')
      .in('status', ['reviewing', 'planned', 'done'])
      .order('votes', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        setIdeas((data as Idea[]) || []);
        setLoading(false);
      });
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="rounded-2xl border border-white/10 bg-[#0b1728] p-5">
        <h1 className="flex items-center gap-2 text-2xl font-black text-white"><Lightbulb className="text-[#0e6b4f]" /> Ötletfal</h1>
        <p className="mt-2 text-sm text-zinc-400">Itt láthatod, milyen ötleteket vizsgálunk, tervezünk vagy készítettünk el. Új ötletet a „Hiba vagy ötlet?” gombbal küldhetsz.</p>
      </header>
      {loading ? <p className="text-zinc-400">Betöltés…</p> : ideas.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-zinc-400">Még nincs jóváhagyott ötlet. Légy te az első!</div>
      ) : ideas.map((idea) => (
        <article key={idea.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-white">{idea.message}</p>
            <span className="shrink-0 rounded-full border border-[#0e6b4f]/40 px-2 py-1 text-xs font-bold text-[#0e6b4f]">{STATUS_LABEL[idea.status] || idea.status}</span>
          </div>
          <p className="mt-3 flex items-center gap-1 text-sm text-zinc-500"><ThumbsUp className="h-4 w-4" /> {idea.votes} szavazat</p>
        </article>
      ))}
    </div>
  );
}
