import { createClient } from 'npm:@supabase/supabase-js@2';

const BASE_URL = 'https://piacpro.hu';

// Statikus oldalaknak nincs valós módosítási dátumuk: lastmod nélkül
// adjuk ki őket, nem hamis „mai” dátummal.
const STATIC_PAGES = [
  { path: '/',                    priority: '1.0', changefreq: 'daily' },
  { path: '/search',              priority: '0.9', changefreq: 'hourly' },
  { path: '/auctions',            priority: '0.9', changefreq: 'hourly' },
  { path: '/jobs',                priority: '0.8', changefreq: 'daily' },
  { path: '/uzleti',              priority: '0.7', changefreq: 'daily' },
  { path: '/producers',           priority: '0.8', changefreq: 'daily' },
  { path: '/otletfal',            priority: '0.6', changefreq: 'daily' },
  { path: '/helyi-vallalkozasok', priority: '0.7', changefreq: 'daily' },
  { path: '/hogyan-mukodik',      priority: '0.5', changefreq: 'monthly' },
  { path: '/biztonsag',           priority: '0.5', changefreq: 'monthly' },
  { path: '/adatvedelem',         priority: '0.4', changefreq: 'monthly' },
  { path: '/rules',               priority: '0.4', changefreq: 'monthly' },
];

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function url(path: string, lastmod?: string | null, priority = '0.6', changefreq = 'weekly'): string {
  // lastmod csak valós updated_at/created_at értékből; hiányában kimarad.
  const lm = lastmod ? lastmod.split('T')[0] : null;
  return `  <url>\n    <loc>${xmlEscape(BASE_URL + path)}</loc>${lm ? `\n    <lastmod>${lm}</lastmod>` : ''}\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
}

Deno.serve(async () => {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      console.error('sitemap: hiányzó SUPABASE_URL vagy SUPABASE_SERVICE_ROLE_KEY');
      return new Response(JSON.stringify({ error: 'A sitemap jelenleg nem elérhető.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const nowIso = new Date().toISOString();

    // service_role lekérdezés az RLS-t megkerüli, ezért a nyilvános
    // láthatóság minden feltételét itt kell szűrni: status='active'
    // ÉS moderation_status='active' (pending/rejected/hidden tartalom
    // URL-je sosem kerülhet ki), lejárat után sem.
    const [listings, auctions, jobs, seekers, producers, businesses] = await Promise.all([
      supabase
        .from('listings')
        .select('id, updated_at')
        .eq('status', 'active')
        .eq('moderation_status', 'active')
        .not('listing_type', 'eq', 'auction')
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('updated_at', { ascending: false })
        .limit(5000),
      supabase
        .from('listings')
        .select('id, updated_at')
        .eq('listing_type', 'auction')
        .eq('status', 'active')
        .eq('moderation_status', 'active')
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('updated_at', { ascending: false })
        .limit(2000),
      supabase
        .from('jobs')
        .select('id, updated_at')
        .eq('status', 'active')
        .eq('moderation_status', 'active')
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('updated_at', { ascending: false })
        .limit(2000),
      supabase
        .from('job_seeker_ads')
        .select('id, updated_at')
        .eq('status', 'active')
        .eq('moderation_status', 'active')
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('updated_at', { ascending: false })
        .limit(2000),
      // A producers táblán nincs is_active / updated_at oszlop sem.
      supabase
        .from('producers')
        .select('id, created_at')
        .order('created_at', { ascending: false })
        .limit(2000),
      supabase
        .from('local_businesses')
        .select('id, slug, updated_at')
        .eq('is_active', true)
        .order('updated_at', { ascending: false })
        .limit(2000),
    ]);

    // Lekérdezési hiba nem adhat csendben csonka/statikus sitemapet:
    // a kereső azt hinné, a dinamikus oldalak megszűntek. Hangos 500,
    // hogy a hiba a naplóban és a Search Console-ban is látszódjon.
    const failed = [
      ['listings', listings.error],
      ['auctions', auctions.error],
      ['jobs', jobs.error],
      ['job_seeker_ads', seekers.error],
      ['producers', producers.error],
      ['local_businesses', businesses.error],
    ].filter(([, error]) => error);
    if (failed.length > 0) {
      for (const [name, error] of failed) {
        console.error(`sitemap: ${name} lekérdezési hiba`, error);
      }
      return new Response(JSON.stringify({ error: 'A sitemap jelenleg nem elérhető.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const urls: string[] = [
      ...STATIC_PAGES.map(p => url(p.path, null, p.priority, p.changefreq)),
    ];

    for (const row of listings.data ?? []) {
      urls.push(url(`/listing/${row.id}`, row.updated_at, '0.7', 'daily'));
    }
    for (const row of auctions.data ?? []) {
      urls.push(url(`/auction/${row.id}`, row.updated_at, '0.8', 'hourly'));
    }
    for (const row of jobs.data ?? []) {
      urls.push(url(`/jobs/${row.id}`, row.updated_at, '0.7', 'daily'));
    }
    for (const row of seekers.data ?? []) {
      urls.push(url(`/jobs/seeker/${row.id}`, row.updated_at, '0.6', 'daily'));
    }
    for (const row of producers.data ?? []) {
      urls.push(url(`/producers/${row.id}`, row.created_at, '0.7', 'weekly'));
    }
    for (const row of businesses.data ?? []) {
      // Kanonikus cím a slug, ha van (a részletező oldal is azt használja).
      urls.push(url(`/helyi-vallalkozasok/${row.slug || row.id}`, row.updated_at, '0.7', 'weekly'));
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>`;

    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (error) {
    console.error('sitemap: váratlan hiba', error);
    return new Response(JSON.stringify({ error: 'A sitemap jelenleg nem elérhető.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
