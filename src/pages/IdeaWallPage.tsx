import { useCallback, useEffect, useState } from 'react';
import PiacLogo from '../components/PiacLogo';
import { supabase } from '../lib/supabase';

type Idea = { id: string; message: string; status: string; votes: number; created_at: string };

const STATUS_LABEL: Record<string, string> = {
  planned: 'Tervezve',
  done: 'Elkészült',
  reviewed: 'Vizsgáljuk',
  // Régi státuszérték ugyanarra: a DB check és az RLS is ismeri.
  reviewing: 'Vizsgáljuk',
};

export default function IdeaWallPage() {
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    supabase
      .from('feedback')
      .select('id,message,status,votes,created_at')
      .eq('category', 'idea')
      .in('status', ['reviewed', 'reviewing', 'planned', 'done'])
      .order('votes', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data, error: fetchError }) => {
        setError(Boolean(fetchError));
        setIdeas((data as Idea[]) || []);
        setLoading(false);
      }, () => {
        setError(true);
        setIdeas([]);
        setLoading(false);
      });
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-5">
        <h1 className="flex items-center gap-3 font-serif text-2xl font-bold text-[#211d1a]"><PiacLogo variant="icon" alt="" className="h-10 w-10 rounded-xl object-cover border border-[#e3d5bd]" /> Ötletfal</h1>
        <p className="mt-2 text-sm text-[#6b5f52]">Itt láthatod, milyen ötleteket vizsgálunk, tervezünk vagy készítettünk el. Új ötletet a „Hiba vagy ötlet?” gombbal küldhetsz.</p>
      </header>
      {loading ? <p role="status" aria-live="polite" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]">Ötletek betöltése…</p> : error ? (
        <div role="alert" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]"><p>Az ötletek most nem tölthetők be. Próbáld újra később.</p><button type="button" onClick={load} className="mt-4 rounded-full bg-[#7a1f2b] px-5 py-2.5 font-bold text-white">Újrapróbálom</button></div>
      ) : ideas.length === 0 ? (
        <div className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]">Még nincs jóváhagyott ötlet. Küldj egyet a „Hiba vagy ötlet?” gombbal!</div>
      ) : ideas.map((idea) => (
        <article key={idea.id} className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><p className="break-words text-[#211d1a]">{idea.message}</p><p className="mt-2 text-xs text-[#6b5f52]">{new Date(idea.created_at).toLocaleDateString('hu-HU')}{idea.votes > 0 ? ` · ${idea.votes} szavazat` : ''}</p></div>
            <span className="shrink-0 rounded-full border border-[#7a1f2b]/40 px-2 py-1 text-xs font-bold text-[#7a1f2b]">{STATUS_LABEL[idea.status] || 'Ismeretlen státusz'}</span>
          </div>
        </article>
      ))}
    </div>
  );
}
