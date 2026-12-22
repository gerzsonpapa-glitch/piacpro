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
  /** Igaz, ha a válasz a minimális fokozaton jött (kliensoldali szűrés kell). */
  minimal?: boolean;
}

/** Egy lekérdezés ennyi idő után hibának számít, nem ragadhat be örökre. */
export const QUERY_TIMEOUT_MS = 12_000;

/**
 * Időkorlát egy lekérdezésre: ha a hálózat/PostgREST válasza elakad, a
 * hívó a fallback értéket kapja vissza ahelyett, hogy a betöltő állapot
 * (profil, termelő, küldés gomb) végleg beragadna. A háttérben futó
 * kérés eredményét ilyenkor eldobjuk — írásnál ezért csak olyan helyen
 * használjuk, ahol az ismétlés nem hozhat létre duplikátumot, vagy a
 * timeoutot végleges hibaként kezeljük (nem próbáljuk újra vakon).
 */
export function withTimeout<T>(promise: PromiseLike<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; resolve(fallback); }
    }, ms);
    Promise.resolve(promise).then(
      (value) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } },
      () => { if (!settled) { settled = true; clearTimeout(timer); resolve(fallback); } },
    );
  });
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

/** Minden join levágása: csak a fő tábla oszlopai maradnak. */
export function stripJoins(select: string): string {
  let out = ''; let depth = 0;
  for (const part of select.split(',')) {
    const opens = (part.match(/\(/g) || []).length;
    const closes = (part.match(/\)/g) || []).length;
    if (depth === 0 && opens === 0) out += (out ? ',' : '') + part.trim();
    depth += opens - closes;
  }
  return out;
}

export async function runResilient<T>(
  build: (select: string, core: boolean, minimal: boolean) => PromiseLike<QueryResultLike<T>>,
  fullSelect: string,
  coreSelect: string,
  minimalSelect?: string,
): Promise<QueryResultLike<T>> {
  const minimal = minimalSelect ?? stripJoins(coreSelect);
  let select = fullSelect;
  let core = false;
  let minimalMode = false;
  // Oszloponkénti kivétel csak néhányszor: a teljes lista 60+ oszlopából
  // sok hiányozhat élőben, egyenként kivéve sosem érnénk el a minimal
  // fokozatot a kísérletkereten belül (ez döntötte el a listákat).
  let strips = 0;
  let last: QueryResultLike<T> = { data: null, error: { message: 'network' } };
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      // Elakadt válasz: kevesebb oszloppal újrapróbálni nem segít, csak
      // többszörözné a várakozást — timeoutnál azonnal hibát adunk vissza,
      // hogy a felület újrapróbálás gombot mutathasson beragadás helyett.
      last = await withTimeout<QueryResultLike<T>>(
        build(select, core, minimalMode),
        QUERY_TIMEOUT_MS,
        { data: null, error: { message: 'timeout', code: 'timeout' } },
      );
    } catch {
      return { data: null, error: { message: 'network' } };
    }
    if (!last.error) return { ...last, minimal: minimalMode };
    if (last.error.code === 'timeout') return last;
    const bad = badColumnFromError(last.error);
    if (bad && strips < 8) {
      const stripped = stripSelectColumn(select, bad);
      if (stripped && stripped !== select) { select = stripped; strips += 1; continue; }
    }
    // Nem oszlophiba (pl. join-kapcsolat PGRST200) vagy szűrőoszlop:
    // következő, egyszerűbb fokozat — core, majd join nélküli minimal.
    if (!core && coreSelect && coreSelect !== select) {
      core = true;
      select = coreSelect;
      strips = 0;
      continue;
    }
    if (!minimalMode && minimal && minimal !== select) {
      core = true;
      minimalMode = true;
      select = minimal;
      strips = 0;
      continue;
    }
    // Végső fokozat: join nélküli minimal (PGRST200/201 join-hibára).
    const joinless = stripJoins(minimal);
    if (joinless && joinless !== select) {
      select = joinless;
      strips = 0;
      continue;
    }
    return last;
  }
  return last;
}

export const CORE_LISTING_COLUMNS =
  'id,seller_id,category_id,title,description,price,currency,condition,location,settlement,lat,lng,images,negotiable,views,status,listing_type,moderation_status,delivery_options,sold_at,ended_at,created_at,updated_at';
export const CORE_PROFILE_COLUMNS = 'id,username,full_name,avatar_url,location,verified';
export const CORE_AUCTION_COLUMNS =
  'id,listing_id,seller_id,starting_price,current_price,ends_at,timer_started,ended_at,status,created_at,updated_at';
export const CORE_JOB_COLUMNS =
  'id,poster_id,title,company,description,category,type,location,salary_min,salary_max,salary_currency,remote,status,moderation_status,applications_count,successful_applicants_count,job_rating_avg,job_rating_count,expires_at,created_at,updated_at';
export const CORE_PRODUCER_COLUMNS =
  'id,user_id,name,bio,avatar_url,location,lat,lng,created_at';
// local_businesses: a létrehozó migrációban nincs settlement oszlop, ezért
// core/minimal szinten szándékosan nem kérjük; kontaktoszlop sincs benne.
export const CORE_BUSINESS_COLUMNS =
  'id,owner_id,name,slug,tagline,description,business_type,logo_url,cover_url,location,categories,is_active,is_verified,is_local_favorite,is_available_today,avg_rating,review_count,created_at';

/** Valóban minimális, join nélküli oszloplisták az utolsó fokozathoz. */
// Kép és dátum a minimális fokozaton is kötelező: nélkülük a kártya
// üres placeholdert és „Ismeretlen időpont”-ot mutatott (2026-12-19-i
// mobil képernyőkép). Mindkettő nyilvános, grantolt oszlop.
export const MINIMAL_LISTING_COLUMNS = 'id,category_id,title,price,status,listing_type,moderation_status,images,location,settlement,delivery_options,views,negotiable,sold_at,ended_at,created_at,updated_at';
export const MINIMAL_AUCTION_COLUMNS = 'id,listing_id,current_price';
// Állás minimális fokozat: admin/lista minden megjelenített mezője benne
// van (hirdető, cég, kategória, helyszín, státusz, moderáció, dátum),
// különben tartalék módban „Ismeretlen állapot/időpont” és üres oszlopok
// látszottak. Mind nyilvános, grantolt oszlop (lásd jobs grant migráció).
export const MINIMAL_JOB_COLUMNS =
  'id,poster_id,title,company,category,type,location,remote,salary_min,salary_max,salary_currency,status,moderation_status,applications_count,successful_applicants_count,job_rating_avg,job_rating_count,expires_at,created_at,updated_at';
export const MINIMAL_PRODUCER_COLUMNS = 'id,name';
export const MINIMAL_BUSINESS_COLUMNS = 'id,name,business_type,is_active,location';
export const CORE_SEEKER_COLUMNS =
  'id,user_id,title,description,category,type,location,remote,expected_salary_min,expected_salary_max,salary_currency,experience,status,expires_at,created_at,updated_at';
export const MINIMAL_SEEKER_COLUMNS = 'id,user_id,title,description,category,type,location,remote,status,moderation_status,expires_at,created_at,updated_at';
/** Részletoldal: core/minimal fokozaton is kell seller_id, kép, leírás, dátum. */
export const CORE_LISTING_DETAIL_COLUMNS =
  'id,seller_id,category_id,title,description,price,currency,condition,location,settlement,images,video_url,negotiable,views,status,listing_type,moderation_status,delivery_options,settlement,created_at,updated_at';
export const MINIMAL_LISTING_DETAIL_COLUMNS =
  'id,seller_id,title,description,price,images,location,settlement,status,listing_type,moderation_status,delivery_options,created_at,updated_at';
export const CORE_DONATION_COLUMNS =
  'id,creator_id,title,description,category,goal_amount,current_amount,images,location,is_verified,status,ends_at,created_at,updated_at';
export const MINIMAL_DONATION_COLUMNS = 'id,creator_id,title,description,goal_amount,current_amount,images,location,status,created_at';
export const CORE_OFFER_COLUMNS =
  'id,donation_id,user_id,type,title,description,category,location,images,status,created_at,updated_at';
export const MINIMAL_OFFER_COLUMNS = 'id,user_id,title,description,location,status,created_at';
export const CORE_SHOP_COLUMNS =
  'id,owner_id,name,slug,description,logo_url,banner_url,category,location,website,is_active,is_verified,created_at,updated_at';
export const MINIMAL_SHOP_COLUMNS = 'id,owner_id,name,slug,description,logo_url,location,is_active,created_at';
export const CORE_SHOP_PRODUCT_COLUMNS =
  'id,shop_id,name,description,price,compare_at_price,category_tag,images,stock,is_active,is_featured,created_at,updated_at';
