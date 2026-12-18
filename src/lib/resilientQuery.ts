/**
 * Vendég lekérdezések ellenálló futtatása.
 *
 * Élő sémaeltérésnél egyetlen hiányzó/nem engedélyezett oszlop az egész
 * PostgREST lekérdezést eldobja (42703 / 42501), így a főoldal, keresés,
 * aukciók, állások és termelők egyszerre üresek/hibásak lesznek.
 * Ez a segéd a hibaüzenetből kiolvassa a hibás oszlopot, kiveszi a
 * select-listából (joinon belül is), és újrapróbálja. Ha a hibás oszlop
 * szűrőben/rendezésben van (nincs a selectben), core módra vált: a hívó
 * ilyenkor csak alap oszlopokat kér és elhagyja az opcionális szűrőket.
 */

export interface QueryErrorLike { message?: string; code?: string }
export interface QueryResultLike<T = unknown> {
  data: T | null;
  error: QueryErrorLike | null;
  count?: number | null;
}

const COLUMN_ERROR = /(?:column|oszlop)\s+(?:[a-z_]+\.)?["']?([a-z_][a-z0-9_]*)["']?\s+(?:does not exist|nem létezik)|permission denied for column\s+["']?([a-z_][a-z0-9_]*)["']?|could not find the ['"]([a-z_][a-z0-9_]*)['"] column/i;

export function badColumnFromError(error: QueryErrorLike | null | undefined): string | null {
  if (!error) return null;
  const text = `${error.code ?? ''} ${error.message ?? ''}`;
  if (!/42703|42501|pgrst204|does not exist|permission denied|could not find/i.test(text)) return null;
  const match = text.match(COLUMN_ERROR);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

/** Kivesz egy oszlopot a select-listából, beágyazott joinból is. */
export function stripSelectColumn(select: string, column: string): string {
  const escaped = column.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = select
    .replace(new RegExp(`(^|[(,])\\s*${escaped}\\s*(?=[,)])`, 'g'), '$1')
    .replace(/\(\s*,/g, '(')
    .replace(/,\s*\)/g, ')')
    .replace(/,\s*,/g, ',')
    .replace(/^,|,$/g, '')
    .trim();
  // Üres join (seller:profiles()) érvénytelen: az egész join kiesik.
  return stripped.replace(/[a-z_]+(?::[a-z_]+(?:![a-z]+)?)?\(\s*\)\s*,?/gi, '')
    .replace(/,\s*,/g, ',').replace(/^,|,$/g, '').trim();
}

export async function runResilient<T>(
  build: (select: string, core: boolean) => PromiseLike<QueryResultLike<T>>,
  fullSelect: string,
  coreSelect: string,
): Promise<QueryResultLike<T>> {
  let select = fullSelect;
  let core = false;
  let last: QueryResultLike<T> = { data: null, error: { message: 'network' } };
  for (let attempt = 0; attempt < 16; attempt += 1) {
    try {
      last = await build(select, core);
    } catch {
      return { data: null, error: { message: 'network' } };
    }
    if (!last.error) return last;
    const bad = badColumnFromError(last.error);
    if (!bad) return last;
    const stripped = stripSelectColumn(select, bad);
    if (stripped && stripped !== select) { select = stripped; continue; }
    if (!core && coreSelect && coreSelect !== select) {
      core = true;
      select = coreSelect;
      continue;
    }
    return last;
  }
  return last;
}

export const CORE_LISTING_COLUMNS =
  'id,seller_id,category_id,title,description,price,currency,condition,location,lat,lng,images,negotiable,views,status,listing_type,created_at,updated_at';
export const CORE_PROFILE_COLUMNS = 'id,username,full_name,avatar_url,location,verified';
export const CORE_AUCTION_COLUMNS =
  'id,listing_id,seller_id,starting_price,current_price,ends_at,status,created_at,updated_at';
export const CORE_JOB_COLUMNS =
  'id,poster_id,title,company,description,category,type,location,salary_min,salary_max,salary_currency,remote,status,created_at,updated_at';
export const CORE_PRODUCER_COLUMNS =
  'id,user_id,name,bio,avatar_url,location,lat,lng,created_at';
