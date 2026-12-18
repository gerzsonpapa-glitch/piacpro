import { supabase } from './supabase';
import { CATEGORY_COLUMNS } from './publicColumns';
import { runResilient } from './resilientQuery';
import type { Category } from './types';

/**
 * Kategórialista ellenálló betöltése.
 *
 * Élő hiba (2026-12-18): hirdetésfeladásnál a kategóriaválasztó üres volt,
 * mert egyetlen lekérdezés kérte a teljes oszloplistát
 * (id,name,slug,icon,description,sort_order,parent_id) rendezés nélkül
 * fallback nélkül. Egyetlen hiányzó/nem engedélyezett oszlop (pl. icon,
 * description vagy sort_order grant) az egész PostgREST választ eldobja
 * (42703/42501), így kanapé sem volt feladható.
 *
 * Fokozatok: teljes → core (id,name,slug,parent_id,sort_order) →
 * minimal (id,name,slug,parent_id). Rendezés csak teljes/core szinten,
 * minimal szinten kliensoldali név szerinti rendezés, hogy sort_order
 * grant hiánya se döntse el a listát. Kitalált fallback kategória-ID-t
 * nem használunk: az ID-k mindig az adatbázisból jönnek.
 */
export const CORE_CATEGORY_COLUMNS = 'id,name,slug,parent_id,sort_order';
export const MINIMAL_CATEGORY_COLUMNS = 'id,name,slug,parent_id';

export interface CategoriesResult {
  categories: Category[];
  error: boolean;
  errorCode: string | null;
}

export async function fetchCategoriesResilient(): Promise<CategoriesResult> {
  const result = await runResilient<Partial<Category>[]>( 
    (select, _core, minimal) => {
      const query = supabase.from('categories').select(select);
      const built = minimal ? query : query.order('sort_order');
      return built as unknown as PromiseLike<{ data: Partial<Category>[] | null; error: { code?: string; message?: string } | null }>;
    },
    CATEGORY_COLUMNS,
    CORE_CATEGORY_COLUMNS,
    MINIMAL_CATEGORY_COLUMNS,
  );
  const rows = (result.data ?? []) as Partial<Category>[];
  const categories = rows
    .filter((row) => row.id && row.name)
    .map((row) => ({
      id: String(row.id),
      name: String(row.name),
      slug: row.slug ?? '',
      icon: row.icon ?? '',
      description: row.description ?? '',
      sort_order: row.sort_order ?? 0,
      parent_id: row.parent_id ?? null,
    }))
    .sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name, 'hu'));
  return {
    categories,
    error: Boolean(result.error) || categories.length === 0,
    errorCode: result.error?.code ?? null,
  };
}
