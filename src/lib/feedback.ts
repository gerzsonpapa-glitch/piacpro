import { supabase } from './supabase';

export type FeedbackType = 'bug' | 'idea' | 'question';

interface FeedbackError { message?: string; code?: string }

/**
 * A feedback tábla élő sémája eltérhet a repó migrációitól (kézzel készült
 * tábla: category/title/page_url/rating, illetve type/page_path változat).
 * Egyetlen hiányzó/felesleges oszlop eddig az egész beküldést eldobta
 * („Nem sikerült elküldeni"), ezért séma-hibánál sorban próbáljuk a
 * változatokat. Csak séma-hibára próbálunk újra: rate-limit / duplikátum /
 * RLS esetén nem küldjük el többször ugyanazt.
 */
export function isFeedbackSchemaError(error: FeedbackError | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || '';
  if (['42703', '42P01', '23502', '23514', 'PGRST204', 'PGRST205'].includes(code)) return true;
  return /column|schema cache|does not exist|not-null|null value|violates check/i.test(error.message || '');
}

export function feedbackPayloadVariants(input: {
  userId: string | null;
  type: FeedbackType;
  message: string;
  pageUrl: string;
}): Record<string, unknown>[] {
  const text = input.message.trim();
  const base = { user_id: input.userId, message: text, status: 'new', votes: 0 };
  return [
    { ...base, category: input.type, title: text.slice(0, 120), page_url: input.pageUrl.slice(0, 500) },
    { ...base, category: input.type, type: input.type, title: text.slice(0, 120), page_url: input.pageUrl.slice(0, 500), page_path: input.pageUrl.slice(0, 500) },
    { ...base, type: input.type, page_path: input.pageUrl.slice(0, 500) },
    { user_id: input.userId, category: input.type, message: text },
    { user_id: input.userId, type: input.type, message: text },
  ];
}

export async function submitFeedback(input: {
  userId: string | null;
  type: FeedbackType;
  message: string;
  pageUrl: string;
}): Promise<{ error: FeedbackError | null }> {
  let lastError: FeedbackError | null = null;
  for (const payload of feedbackPayloadVariants(input)) {
    const { error } = await supabase.from('feedback').insert(payload);
    if (!error) return { error: null };
    lastError = error;
    if (!isFeedbackSchemaError(error)) return { error };
  }
  return { error: lastError };
}
