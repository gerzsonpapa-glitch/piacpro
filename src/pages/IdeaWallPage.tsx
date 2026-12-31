import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { CheckCircle2, Heart, Lightbulb, MessageCircle, Sparkles, ThumbsUp, Pencil, Trash2, Trophy } from 'lucide-react';
import PiacLogo from '../components/PiacLogo';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import {
  IDEA_COMMENTS_LIMIT, IDEA_LIST_LIMIT, IDEA_STATUS_LABEL, OWN_IDEA_LIMIT, addIdeaComment, canDeleteIdea, deleteIdea, loadIdeaComments, loadIdeas, monthlyBestIdea, sortIdeas, toggleIdeaVote, updateOwnIdea, type IdeaComment,
  type Idea, type IdeaSort,
} from '../lib/ideaWall';
import ModalPortal from '../components/ModalPortal';

export default function IdeaWallPage() {
  const { user, profile } = useAuth();
  const { navigate } = useRouter();
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [myVotes, setMyVotes] = useState<Set<string>>(new Set());
  const [votingReady, setVotingReady] = useState(false);
  const [sort, setSort] = useState<IdeaSort>('votes');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [votingId, setVotingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Idea | null>(null);
  useEscapeClose(() => setConfirmDelete(null), !!confirmDelete);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Idea | null>(null);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [comments, setComments] = useState<IdeaComment[]>([]);
  const [openComments, setOpenComments] = useState<string | null>(null);
  // Hozzászólás-szöveg ötlet-ID szerint: másik ötlet megnyitása nem viszi át.
  const [commentTexts, setCommentTexts] = useState<Record<string, string>>({});
  const [commentBusyId, setCommentBusyId] = useState<string | null>(null);
  const [cardError, setCardError] = useState<{ ideaId: string; message: string } | null>(null);
  const [editError, setEditError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [listTruncated, setListTruncated] = useState(false);
  const [ownTruncated, setOwnTruncated] = useState(false);
  useEscapeClose(() => { if (!savingEdit) setEditing(null); }, !!editing);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await loadIdeas(user?.id ?? null);
      setIdeas(result.ideas);
      setMyVotes(result.myVotes);
      setVotingReady(result.votingReady);
      setListTruncated(result.truncated);
      setOwnTruncated(result.ownTruncated);
      setComments(await loadIdeaComments());
      setError(result.ownLoadFailed ? 'Saját ötleteid betöltése nem sikerült, próbáld újra.' : '');
    } catch {
      setError('Az ötletek most nem tölthetők be. Próbáld újra később.');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onSubmitted = (event: Event) => { if ((event as CustomEvent<{ type?: string }>).detail?.type === 'idea') void load(); };
    window.addEventListener('piacpro:feedback-submitted', onSubmitted);
    return () => window.removeEventListener('piacpro:feedback-submitted', onSubmitted);
  }, [load]);

  const sorted = useMemo(() => {
    const ownPending = ideas.filter((idea) => user && idea.user_id === user.id && !['reviewed','reviewing','planned','done'].includes(idea.status));
    const rest = ideas.filter((idea) => !ownPending.some((own) => own.id === idea.id));
    return [...ownPending, ...sortIdeas(rest, sort)];
  }, [ideas, sort, user]);
  const best = useMemo(() => monthlyBestIdea(ideas), [ideas]);
  const openIdeaForm = () => {
    window.dispatchEvent(new CustomEvent('piacpro:open-feedback', { detail: { type: 'idea' } }));
  };

  async function vote(idea: Idea) {
    if (!user) { navigate('/login'); return; }
    if (idea.user_id === user.id) return;
    setVotingId(idea.id);
    setCardError(null);
    try {
      const result = await toggleIdeaVote(idea.id);
      setIdeas((prev) => prev.map((item) => item.id === idea.id ? { ...item, votes: result.votes } : item));
      setMyVotes((prev) => {
        const next = new Set(prev);
        if (result.voted) next.add(idea.id); else next.delete(idea.id);
        return next;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setCardError({ ideaId: idea.id, message: message === 'timeout'
        ? 'A szavazás eredménye nem igazolható (időtúllépés). Frissítsd az oldalt, mielőtt újra próbálod.'
        : /saját|own/i.test(message)
          ? 'Saját ötletedre nem szavazhatsz.'
          : 'A szavazás most nem sikerült. Próbáld újra később.' });
    } finally {
      setVotingId(null);
    }
  }

  async function removeIdea(idea: Idea) {
    setDeletingId(idea.id);
    setDeleteError('');
    try {
      await deleteIdea(idea.id);
      setIdeas((prev) => prev.filter((item) => item.id !== idea.id));
      setConfirmDelete(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      // A hiba a modálban marad látható, nem zárjuk be alóla.
      setDeleteError(message === 'timeout'
        ? 'A törlés eredménye nem igazolható (időtúllépés). Frissítsd az oldalt, mielőtt újra próbálod.'
        : /delete_idea|schema cache|PGRST202/i.test(message)
          ? 'Az ötlettörlés még nincs élesítve az adatbázisban. Próbáld később.'
          : message || 'Az ötlet törlése nem sikerült.');
    } finally {
      setDeletingId(null);
    }
  }

  async function submitComment(idea: Idea) {
    if (!user) { navigate('/login'); return; }
    const text = commentTexts[idea.id] ?? '';
    if (text.trim().length < 2 || commentBusyId) return;
    setCommentBusyId(idea.id); setCardError(null);
    try {
      await addIdeaComment(idea.id, text);
      setCommentTexts((prev) => ({ ...prev, [idea.id]: '' }));
      setComments(await loadIdeaComments());
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setCardError({ ideaId: idea.id, message: message === 'timeout'
        ? 'A hozzászólás mentése nem igazolható (időtúllépés). Frissítsd az oldalt, mielőtt újra küldöd, különben duplikálódhat.'
        : message || 'A hozzászólás nem mentődött el.' });
    } finally { setCommentBusyId(null); }
  }

  async function saveEdit() {
    if (!editing || editText.trim().length < 3) return;
    setSavingEdit(true); setEditError('');
    try { await updateOwnIdea(editing.id, editText); setEditing(null); await load(); }
    catch (err) {
      const message = err instanceof Error ? err.message : '';
      setEditError(message === 'timeout'
        ? 'A módosítás mentése nem igazolható (időtúllépés). Frissítsd az oldalt, mielőtt újra próbálod.'
        : message || 'Az ötlet módosítása nem sikerült.');
    }
    finally { setSavingEdit(false); }
  }
  return (
    <div className="mx-auto w-full max-w-[680px] space-y-4">
      <header className="relative overflow-hidden rounded-3xl border border-[#e3d5bd] bg-gradient-to-br from-[#fffdf8] via-[#faf3e6] to-[#f3e7d3] p-5 shadow-[0_18px_45px_rgba(90,60,30,0.10)] sm:p-7">
        <div className="piac-folk-divider absolute inset-x-0 top-0" aria-hidden="true" />
        <div className="relative">
          <h1 className="flex items-center gap-3 font-serif text-2xl font-bold text-[#211d1a] sm:text-3xl"><PiacLogo variant="icon" alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-sm" /> Ötletfal</h1>
          <p className="mt-4 flex items-start gap-2 font-serif text-xl font-bold leading-snug text-[#7a1f2b] sm:text-2xl">
            <Sparkles aria-hidden="true" className="mt-1 h-5 w-5 shrink-0" /> Van egy ötleted? Szívesen fogadjuk!
          </p>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5c5145] sm:text-base">
            Írd le, mitől lenne könnyebb, szebb vagy hasznosabb a PiacPro. Szavazz mások ötleteire is: egy felhasználó egy ötletre egyszer szavazhat, a szavazat visszavonható. Saját ötletedre nem szavazhatsz.
          </p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
            <button type="button" onClick={openIdeaForm} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white shadow-md transition hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
              <Lightbulb aria-hidden="true" className="h-5 w-5" /> Elküldöm az ötletem
            </button>
            <p className="flex items-center gap-1.5 text-sm text-[#6b5f52]"><Heart aria-hidden="true" className="h-4 w-4 shrink-0 text-[#7a1f2b]" /> Minden ötletet szívesen fogadok. <span className="font-semibold text-[#211d1a]">— Vörös</span></p>
          </div>
          <p className="mt-4 text-xs text-[#6b5f52]">Ötleted „Új” vagy „Vizsgáljuk” állapotban csak te látod. Nyilvánosan akkor jelenik meg az Ötletfalon, ha „Tervezve” állapotot kap, később „Megvalósult” lehet.</p>
        </div>
      </header>

      {best && (
        <section aria-label="Havi legjobb ötlet" className="rounded-3xl border border-[#7a1f2b]/30 bg-[#7a1f2b]/5 p-5">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#7a1f2b]"><Trophy aria-hidden="true" className="h-4 w-4" /> A hónap legtöbb szavazatot kapott ötlete · {`${best.votes} szavazat`}</p>
          <p className="mt-2 break-words font-serif text-lg font-bold text-[#211d1a]">{best.message}</p>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Ötletek sorrendje">
        {([['votes', 'Legtöbb szavazat'], ['newest', 'Legújabb']] as Array<[IdeaSort, string]>).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={sort === value} onClick={() => setSort(value)}
            className={sort === value
              ? 'min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white'
              : 'min-h-[44px] rounded-full border border-[#e3d5bd] bg-[#fffdf8] px-4 py-2 text-sm font-bold text-[#6b5f52]'}>
            {label}
          </button>
        ))}
        {!votingReady && !loading && <span className="text-xs text-[#6b5f52]">A szavazás hamarosan elérhető.</span>}
      </div>

      {error && ideas.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-center text-sm text-[#7a1f2b]">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 font-bold text-white">Újrapróbálom</button>
        </div>
      )}
      {(listTruncated || ownTruncated || comments.length >= IDEA_COMMENTS_LIMIT) && !loading && (
        <p className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-3 text-xs text-[#6b5f52]">
          {listTruncated && <>Csak a legtöbb szavazatot kapott {IDEA_LIST_LIMIT} ötlet látszik; a sorrend is ezeken belül értendő. </>}
          {ownTruncated && <>Saját ötleteidből csak a legutóbbi {OWN_IDEA_LIMIT} látszik. </>}
          {comments.length >= IDEA_COMMENTS_LIMIT && <>Hozzászólásokból csak a legutóbbi {IDEA_COMMENTS_LIMIT} látszik, ezért a darabszámok is csak ezeket számolják.</>}
        </p>
      )}
      {loading ? (
        <div role="status" aria-label="Ötletek betöltése" className="space-y-3">
          <div className="flex min-h-20 items-center justify-center rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] px-4 text-sm font-bold text-[#7a1f2b]">Ötletek betöltése…</div>
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} aria-hidden="true" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4">
              <div className="h-4 w-3/4 rounded bg-[#f3e7cf]" />
              <div className="mt-3 h-3 w-1/3 rounded bg-[#f3e7cf]" />
            </div>
          ))}
        </div>
      ) : error && ideas.length === 0 ? (
        <div role="alert" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center">
          <p className="font-serif text-lg font-bold text-[#211d1a]">Az ötletek most nem tölthetők be.</p>
          <p className="mt-1 text-sm text-[#6b5f52]">Ez betöltési hiba, nem azt jelenti, hogy nincs ötlet.</p>
          <button type="button" onClick={() => void load()} className="mt-4 min-h-[48px] rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">Újrapróbálom</button>
        </div>
      ) : sorted.length === 0 ? (
        <div className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-center text-[#6b5f52]">
          <p className="font-serif text-lg font-bold text-[#211d1a]">Te lehetsz az első, akinek az ötlete ide kerül!</p>
          <button type="button" onClick={openIdeaForm} className="mt-4 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white"><Lightbulb aria-hidden="true" className="h-5 w-5" /> Elküldöm az ötletem</button>
        </div>
      ) : sorted.map((idea) => {
        const own = Boolean(user && idea.user_id === user.id);
        const voted = myVotes.has(idea.id);
        return (
          <article key={idea.id} className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words text-[#211d1a]">{idea.message}</p>
                <p className="mt-2 text-xs text-[#6b5f52]">{new Date(idea.created_at).toLocaleDateString('hu-HU')} · {`${idea.votes} szavazat`}{own ? ' · saját ötleted' : ''}</p>
              </div>
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-xs font-bold ${idea.status === 'done' ? 'border-[#7a1f2b] bg-[#7a1f2b] text-white' : 'border-[#7a1f2b]/40 text-[#7a1f2b]'}`}>
                {idea.status === 'done' && <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />}
                {IDEA_STATUS_LABEL[idea.status] || 'Ismeretlen státusz'}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" disabled={own || votingId === idea.id || (!!user && !votingReady)}
              aria-pressed={voted} onClick={() => void vote(idea)}
              className={voted
                ? 'inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white disabled:opacity-60'
                : 'inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#7a1f2b]/40 px-4 py-2 text-sm font-bold text-[#7a1f2b] disabled:opacity-50'}>
              <ThumbsUp aria-hidden="true" className="h-4 w-4" />
              {own ? 'Saját ötletre nem szavazhatsz' : voted ? 'Szavazat visszavonása' : user ? 'Szavazok rá' : 'Belépek és szavazok'}
            </button>
            <button type="button" aria-expanded={openComments===idea.id} onClick={() => setOpenComments(openComments===idea.id?null:idea.id)} className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#7a1f2b]/40 px-4 py-2 text-sm font-bold text-[#7a1f2b]"><MessageCircle aria-hidden="true" className="h-4 w-4" /> Hozzászólások ({comments.filter((c)=>c.feedback_id===idea.id).length})</button>
            {own && <button type="button" onClick={() => { setEditing(idea); setEditText(idea.message); setEditError(''); }} className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#7a1f2b]/40 px-4 py-2 text-sm font-bold text-[#7a1f2b]"><Pencil aria-hidden="true" className="h-4 w-4" /> Szerkesztés</button>}
            {canDeleteIdea(idea, user?.id, profile?.role) && (
              <button type="button" disabled={deletingId === idea.id} onClick={() => { setConfirmDelete(idea); setDeleteError(''); }}
                aria-label="Ötlet törlése"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#7a1f2b]/40 px-4 py-2 text-sm font-bold text-[#7a1f2b] disabled:opacity-50">
                <Trash2 aria-hidden="true" className="h-4 w-4" /> Törlés
              </button>
            )}
            </div>
            {cardError?.ideaId === idea.id && (
              <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{cardError.message}</p>
            )}
            {openComments===idea.id && (
              <div className="mt-3 space-y-2 border-t border-[#e3d5bd] pt-3">
                {comments.filter((c)=>c.feedback_id===idea.id).map((c)=>(
                  <div key={c.id} className="rounded-xl bg-[#f7f1e7] p-3 text-sm"><p className="font-bold text-[#211d1a]">{c.author?.full_name || c.author?.username || 'Felhasználó'}</p><p className="mt-1 break-words text-[#4a4239]">{c.message}</p></div>
                ))}
                {comments.every((c)=>c.feedback_id!==idea.id) && <p className="text-sm text-[#6b5f52]">Még nincs hozzászólás. Légy te az első!</p>}
                <label className="block text-sm font-bold text-[#211d1a]">Hozzászólásod
                  <textarea value={commentTexts[idea.id] ?? ''} onChange={(e)=>setCommentTexts((prev)=>({ ...prev, [idea.id]: e.target.value }))} rows={3} maxLength={1000} aria-label="Hozzászólásod ehhez az ötlethez" className="mt-1 w-full rounded-xl border border-[#e3d5bd] bg-white p-3 text-base font-normal" placeholder="Írd le a véleményed…" />
                </label>
                <button type="button" disabled={commentBusyId === idea.id || (!!user && (commentTexts[idea.id] ?? '').trim().length<2)} onClick={()=>void submitComment(idea)} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{commentBusyId === idea.id?'Küldés…':user?'Hozzászólok':'Belépek és hozzászólok'}</button>
              </div>
            )}
          </article>
        );
      })}
      {editing && (<ModalPortal><div className="piac-modal-overlay fixed inset-0 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Ötlet szerkesztése"><div className="w-full max-w-md rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 shadow-xl"><h2 className="font-serif text-lg font-bold text-[#211d1a]">Ötlet szerkesztése</h2><p className="mt-1 text-sm text-[#6b5f52]">Mentés után az ötlet újra „Új” állapotba kerül, és csak „Tervezve” állapotban lesz újra nyilvános.</p><textarea value={editText} onChange={(e)=>setEditText(e.target.value)} rows={5} maxLength={2000} aria-label="Ötlet szövege" className="mt-4 w-full rounded-2xl border border-[#e3d5bd] bg-white p-3 text-base text-[#211d1a]" />{editError && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{editError}</p>}<div className="mt-4 flex gap-2"><button type="button" disabled={savingEdit || editText.trim().length<3} onClick={()=>void saveEdit()} className="min-h-[48px] flex-1 rounded-full bg-[#7a1f2b] px-5 font-bold text-white disabled:opacity-60">{savingEdit?'Mentés…':'Mentem'}</button><button type="button" disabled={savingEdit} onClick={()=>setEditing(null)} className="min-h-[48px] flex-1 rounded-full border border-[#e3d5bd] px-5 font-bold text-[#5c5145]">Mégsem</button></div></div></div></ModalPortal>)}
      {confirmDelete && (
        <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-[130] flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Ötlet törlésének megerősítése">
          <div className="w-full max-w-md rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 shadow-xl">
            <h2 className="font-serif text-lg font-bold text-[#211d1a]">Biztosan törlöd ezt az ötletet?</h2>
            <p className="mt-2 break-words text-sm text-[#5c5145]">„{confirmDelete.message}”</p>
            <p className="mt-2 text-sm text-[#6b5f52]">A törlés végleges, a szavazatok is törlődnek. A művelet auditnaplóba kerül.</p>
            {deleteError && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{deleteError}</p>}
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" disabled={deletingId === confirmDelete.id} onClick={() => void removeIdea(confirmDelete)}
                className="min-h-[48px] flex-1 rounded-full bg-[#7a1f2b] px-5 py-3 font-bold text-white disabled:opacity-60">
                {deletingId === confirmDelete.id ? 'Törlés…' : 'Igen, törlöm'}
              </button>
              <button type="button" disabled={deletingId === confirmDelete.id} onClick={() => setConfirmDelete(null)}
                className="min-h-[48px] flex-1 rounded-full border border-[#e3d5bd] px-5 py-3 font-bold text-[#5c5145] disabled:opacity-60">
                Mégsem
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}
    </div>
  );
}
