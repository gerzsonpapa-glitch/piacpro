import { supabase } from './supabase';
import { withTimeout, QUERY_TIMEOUT_MS } from './resilientQuery';

export type FeedbackType = 'bug' | 'idea' | 'question';

interface FeedbackError { message?: string; code?: string }

/**
 * A feedback tábla élő sémája eltérhet a repó migrációitól (kézzel készült
 * tábla: category/title/page_url/rating, illetve type/page_path változat).
 * Egyetlen hiányzó/felesleges oszlop eddig az egész beküldést eldobta
 * („Nem sikerült elküldeni"), ezért séma-hibánál sorban próbáljuk a
 * változatokat. Csak séma-hibára próbálunk újra: rate-limit / duplikátum
 * esetén nem küldjük el többször ugyanazt.
 */
export function isFeedbackSchemaError(error: FeedbackError | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || '';
  // 22P02: enum típusú category/status oszlop eltérő értékkészlettel —
  // a minimál változat (alapértelmezett státusz/kategória) még átmehet.
  if (['42703', '42P01', '23502', '23514', '22P02', 'PGRST204', 'PGRST205'].includes(code)) return true;
  return /column|schema cache|does not exist|not-null|null value|violates check|invalid input value for enum/i.test(error.message || '');
}

export function feedbackPayloadVariants(input: {
  userId: string | null;
  type: FeedbackType;
  message: string;
  pageUrl: string;
}): Record<string, unknown>[] {
  const text = input.message.trim();
  const title = text.slice(0, 120);
  const page = input.pageUrl.slice(0, 500);
  const base = { user_id: input.userId, message: text, status: 'new', votes: 0 };
  const variants: Record<string, unknown>[] = [
    { ...base, category: input.type, type: input.type, title, page_url: page, page_path: page },
    { ...base, category: input.type, title, page_url: page },
    { ...base, type: input.type, title, page_path: page },
    { ...base, type: input.type, page_path: page },
    // Kézzel készült táblán a rating NOT NULL lehet alapértelmezés nélkül:
    // enélkül minden fenti változat 23502-vel elhasalt.
    { ...base, category: input.type, title, page_url: page, rating: 0 },
    { ...base, type: input.type, title, page_path: page, rating: 0 },
    { user_id: input.userId, category: input.type, message: text },
    { user_id: input.userId, type: input.type, message: text },
    // Kategória nélküli minimál csak ötletnél mehet: DB-alapértelmezés
    // 'idea', így hiba/kérdés ötletté válna és az Ötletfalra kerülne.
    ...(input.type === 'idea'
      ? [{ user_id: input.userId, message: text }, { message: text }]
      : []),
  ];
  // Azonos változatot nem küldünk kétszer.
  const seen = new Set<string>();
  return variants.filter((v) => {
    const key = JSON.stringify(v);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function insertFeedbackVariants(
  variants: Record<string, unknown>[],
): Promise<{ error: FeedbackError | null }> {
  let lastError: FeedbackError | null = null;
  for (const payload of variants) {
    let error: FeedbackError | null;
    try {
      ({ error } = await withTimeout<{ error: FeedbackError | null }>(
        supabase.from('feedback').insert(payload),
        QUERY_TIMEOUT_MS,
        { error: { message: 'timeout', code: 'timeout' } },
      ));
    } catch {
      // Hálózati hiba: a sor már bekerülhetett, nem küldjük újra.
      return { error: { message: 'network' } };
    }
    if (!error) return { error: null };
    lastError = error;
    if (!isFeedbackSchemaError(error)) return { error };
  }
  return { error: lastError };
}

export async function submitFeedback(input: {
  userId: string | null;
  type: FeedbackType;
  message: string;
  pageUrl: string;
}): Promise<{ error: FeedbackError | null }> {
  const result = await insertFeedbackVariants(feedbackPayloadVariants(input));
  if (!result.error) return result;
  // Bejelentkezve, de a user_id FK/RLS miatt elutasítva (hiányzó
  // profil-sor vagy lejárt munkamenet): a visszajelzés anonimként is
  // elfogadott, ezért egyszer user_id nélkül is megpróbáljuk, ahelyett
  // hogy a felhasználó üzenete elveszne. A sor ilyenkor biztosan nem
  // került be, duplikátum nem keletkezik.
  const code = result.error.code || '';
  if (input.userId && input.type !== 'idea' && (code === '23503' || code === '42501')) {
    return insertFeedbackVariants(feedbackPayloadVariants({ ...input, userId: null }));
  }
  return result;
}
