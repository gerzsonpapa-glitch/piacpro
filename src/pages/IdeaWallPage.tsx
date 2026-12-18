import { useCallback, useEffect, useState } from 'react';
import { Heart, Lightbulb, Sparkles } from 'lucide-react';
import PiacLogo from '../components/PiacLogo';
import { supabase } from '../lib/supabase';
import { withTimeout, QUERY_TIMEOUT_MS } from '../lib/resilientQuery';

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

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    // Séma-változatok: category/votes oszlop hiányában type, illetve
    // minimál oszloplista — egyetlen hiányzó oszlop ne döntse el az
    // egész ötletfalat (a beküldés ugyanezeket a változatokat próbálja).
    const tiers: Array<() => PromiseLike<{ data: unknown; error: { message?: string } | null }>> = [
      () => supabase.from('feedback').select('id,message,status,votes,created_at')
        .eq('category', 'idea').in('status', ['reviewed', 'reviewing', 'planned', 'done'])
        .order('votes', { ascending: false }).order('created_at', { ascending: false }).limit(50),
      () => supabase.from('feedback').select('id,message,status,created_at')
        .eq('type', 'idea').in('status', ['reviewed', 'reviewing', 'planned', 'done'])
        .order('created_at', { ascending: false }).limit(50),
      () => supabase.from('feedback').select('id,message,status,created_at')
        .eq('category', 'idea').order('created_at', { ascending: false }).limit(50),
    ];
    for (const tier of tiers) {
      try {
        const { data, error: fetchError } = await withTimeout(tier(), QUERY_TIMEOUT_MS,
          { data: null, error: { message: 'timeout' } });
        if (fetchError) continue;
        const rows = ((data ?? []) as Array<Partial<Idea>>)
          .filter((row) => ['reviewed', 'reviewing', 'planned', 'done'].includes(String(row.status)))
          .map((row) => ({
            id: String(row.id), message: String(row.message ?? ''),
            status: String(row.status), votes: Number(row.votes ?? 0),
            created_at: String(row.created_at ?? ''),
          }));
        setIdeas(rows);
        setError(false);
        setLoading(false);
        return;
      } catch { /* következő fokozat */ }
    }
    setError(true);
    setIdeas([]);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const openIdeaForm = () => {
    window.dispatchEvent(new CustomEvent('piacpro:open-feedback', { detail: { type: 'idea' } }));
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="relative overflow-hidden rounded-3xl border border-[#e3d5bd] bg-gradient-to-br from-[#fffdf8] via-[#faf3e6] to-[#f3e7d3] p-5 shadow-sm sm:p-7">
        <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rotate-45 rounded-[1.75rem] border border-[#7a1f2b]/15 bg-[#7a1f2b]/5" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-12 right-16 h-24 w-24 rotate-45 rounded-[1.25rem] border border-[#c9b896]/40" />
        <div className="relative">
          <h1 className="flex items-center gap-3 font-serif text-2xl font-bold text-[#211d1a] sm:text-3xl"><PiacLogo variant="icon" alt="" className="h-11 w-11 shrink-0 rounded-xl border border-[#e3d5bd] object-cover" /> Ötletfal</h1>
          <p className="mt-4 flex items-start gap-2 font-serif text-xl font-bold leading-snug text-[#7a1f2b] sm:text-2xl">
            <Sparkles aria-hidden="true" className="mt-1 h-5 w-5 shrink-0" />
            Van egy ötleted? Szívesen fogadjuk!
          </p>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5c5145] sm:text-base">
            A PiacPro értetek készül, ezért a ti ötleteitek számítanak a legjobban. Írd le bátran, mitől lenne könnyebb, szebb vagy hasznosabb az oldal — legyen az egy apró javítás vagy egy nagy új funkció. Minden ötletet elolvasunk, és amit tudunk, meg is valósítunk belőle.
          </p>
          <ul className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-[#6b5f52] sm:text-sm" aria-label="Ötlet példák">
            {['Új funkció', 'Könnyebb hirdetésfeladás', 'Termelőknek, vállalkozásoknak', 'Közösségi ötlet', 'Valami hiányzik?'].map((label) => (
              <li key={label} className="rounded-full border border-[#c9b896]/70 bg-[#fffdf8]/80 px-3 py-1.5">{label}</li>
            ))}
          </ul>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
            <button type="button" onClick={openIdeaForm} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white shadow-md transition hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
              <Lightbulb aria-hidden="true" className="h-5 w-5" /> Elküldöm az ötletem
            </button>
            <p className="flex items-center gap-1.5 text-sm text-[#6b5f52]">
              <Heart aria-hidden="true" className="h-4 w-4 shrink-0 text-[#7a1f2b]" />
              Szívesen fogadom minden ötleteteket. <span className="font-semibold text-[#211d1a]">— Vörös</span>
            </p>
          </div>
          <p className="mt-4 text-xs text-[#6b5f52]">Itt láthatod, milyen ötleteket vizsgálunk, tervezünk vagy készítettünk már el. Az új ötletek jóváhagyás után jelennek meg az Ötletfalon.</p>
        </div>
      </header>
      {loading ? <p role="status" aria-live="polite" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]">Ötletek betöltése…</p> : error ? (
        <div role="alert" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]"><p>Az ötletek most nem tölthetők be. Próbáld újra később.</p><button type="button" onClick={() => { void load(); }} className="mt-4 rounded-full bg-[#7a1f2b] px-5 py-2.5 font-bold text-white">Újrapróbálom</button></div>
      ) : ideas.length === 0 ? (
        <div className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]">
          <p className="font-serif text-lg font-bold text-[#211d1a]">Te lehetsz az első, akinek az ötlete ide kerül!</p>
          <p className="mx-auto mt-1 max-w-md text-sm">Még nincs jóváhagyott ötlet az Ötletfalon. Írd le, mit szeretnél a PiacPrón látni — szívesen fogadjuk.</p>
          <button type="button" onClick={openIdeaForm} className="mt-4 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white shadow-md transition hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
            <Lightbulb aria-hidden="true" className="h-5 w-5" /> Elküldöm az ötletem
          </button>
        </div>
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
