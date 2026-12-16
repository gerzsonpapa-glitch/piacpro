import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Hiányzó környezeti változó esetén (pl. Vercel Preview, ahol a
  // VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY nincs engedélyezve)
  // a createClient hibát dobna, és az egész oldal fekete maradna.
  // Helyette az alkalmazás felülete betölt, csak az adatlekérés nem működik,
  // amíg a változókat be nem állítják az adott környezetre.
  console.error(
    'PiacPro: hiányzik a VITE_SUPABASE_URL vagy a VITE_SUPABASE_ANON_KEY környezeti változó ebben a környezetben. ' +
      'Vercelen: Settings → Environment Variables → engedélyezd a Preview környezetre is, majd redeploy.'
  );
}

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key'
);
