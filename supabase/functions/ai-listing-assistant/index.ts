import "jsr:@supabase/functions-js/edge-runtime.d.ts";

interface RequestBody {
  userText: string;
  imageBase64List?: string[]; // optional base64 images
  mode?: "generate" | "scam_check" | "price_estimate" | "categorize" | "moderate";
}

interface AIListingResult {
  title: string;
  description: string;
  category: string;
  tags: string[];
  suggestedPrice: number | null;
  seoText: string;
  scamRisk?: "low" | "medium" | "high";
  scamReasons?: string[];
}

// A felhasználó szövegében kifejezetten megadott forintár. Méret/darabszám
// (pl. 200x100 cm, 2 db) sosem ár: csak Ft/forint/ár környezet számít.
function parseExplicitHufPrice(text: string): number | null {
  const normalized = text.replace(/\u00a0/g, " ");
  const ezer = normalized.match(/(\d+(?:[.,]\d+)?)\s*ezer\s*(?:ft|forint)\b/i)
    ?? normalized.match(/(?:ár|ara|áron|kikiáltási ár)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*ezer\b/i);
  if (ezer) {
    const value = Math.round(Number(ezer[1].replace(",", ".")) * 1000);
    if (value > 0 && value <= 100_000_000) return value;
  }
  const patterns = [
    /(\d{1,3}(?:[ .]\d{3})+|\d+)\s*(?:ft|forint)\b/i,
    /(?:ár|ara|áron|kikiáltási ár)\s*[:=]?\s*(\d{1,3}(?:[ .]\d{3})+|\d+)/i,
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    const value = Number(match[1].replace(/[ .]/g, ""));
    if (Number.isInteger(value) && value > 0 && value <= 100_000_000) return value;
  }
  return null;
}

// Kitalált ár elleni determinisztikus zár, nem csak prompt: generate módban
// csak a felhasználó által kifejezetten megadott ár mehet vissza, pontosan
// azzal az értékkel. Becsült árat kizárólag kifejezett price_estimate kérés
// adhat; minden más esetben suggestedPrice null, akármit is ír a modell.
function resolveSuggestedPrice(mode: string, userText: string, modelPrice: unknown): number | null {
  const explicit = parseExplicitHufPrice(userText);
  if (explicit) return explicit;
  if (mode !== "price_estimate") return null;
  return typeof modelPrice === "number" && Number.isFinite(modelPrice) && modelPrice > 0 && modelPrice <= 100_000_000
    ? Math.round(modelPrice)
    : null;
}

// Kitalált márka elleni determinisztikus zár, nem csak prompt: kép nélkül a
// modell nem tudhatja a márkát, ezért ismert márkanév csak akkor maradhat a
// címben/leírásban/tagben/SEO-ban, ha a felhasználó szövegében szerepel
// (ékezet- és kisbetű-függetlenül, ismert rövidítéssel is, pl. PS5).
// Képpel a márka látszhat a terméken, ott a prompt szabálya érvényes.
const KNOWN_BRANDS: string[] = [
  "Samsung", "Galaxy", "Apple", "iPhone", "iPad", "MacBook", "Xiaomi", "Redmi", "Huawei", "Honor",
  "Sony", "LG", "Philips", "Bosch", "Siemens", "Electrolux", "Whirlpool", "Indesit",
  "Beko", "Gorenje", "Zanussi", "AEG", "Miele", "Dyson", "Rowenta", "Tefal", "Kärcher",
  "PlayStation", "Xbox", "Nintendo", "Lenovo", "HP", "Dell", "Asus", "Acer", "MSI",
  "Volkswagen", "Škoda", "Skoda", "Opel", "Ford", "Toyota", "Suzuki", "Audi", "BMW",
  "Mercedes", "Renault", "Peugeot", "Citroën", "Fiat", "Dacia", "Kia", "Hyundai",
  "Nissan", "Honda", "Mazda", "KTM", "Cube", "Trek", "Specialized", "Adidas", "Nike",
  "Puma", "Zara", "H&M", "IKEA", "JYSK", "Lego", "LEGO",
];
const BRAND_ALIASES: Record<string, string[]> = {
  playstation: ["ps5", "ps4", "ps3", "playstation"],
  iphone: ["iphone"],
  macbook: ["macbook"],
  ipad: ["ipad"],
  skoda: ["skoda"],
  citroen: ["citroen"],
  karcher: ["karcher"],
  lego: ["lego"],
};
function normalizeForBrand(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function brandMentionedByUser(brand: string, normalizedUserText: string): boolean {
  const key = normalizeForBrand(brand);
  const forms = BRAND_ALIASES[key] ?? [key];
  return forms.some((f) => new RegExp(`(^|[^a-z0-9])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(normalizedUserText));
}
function scrubInventedBrands(text: string, userText: string, hasImages: boolean): string {
  if (!text || hasImages) return text;
  const normalizedUser = normalizeForBrand(userText);
  let out = text;
  for (const brand of KNOWN_BRANDS) {
    if (brandMentionedByUser(brand, normalizedUser)) continue;
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Márkanév + esetleges magyar toldalék (Samsungot, iPhone-t, Suzukival).
    out = out.replace(new RegExp(`(^|[^\\p{L}0-9])${escaped}(?:-(?:t|ot|et|öt|val|vel|ról|ről|ra|re|ban|ben|ból|ből|hoz|hez|höz|nál|nél|ig|ként))?(?:ot|et|öt|at|t|val|vel|ról|ről|ra|re|ban|ben|ból|ből|hoz|hez|höz|nál|nél|ként)?(?=$|[^\\p{L}0-9])`, "giu"), "$1");
  }
  return out
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^\s*[-–—,.:;]\s*/, "")
    .trim();
}
function scrubInventedBrandTags(tags: string[], userText: string, hasImages: boolean): string[] {
  if (hasImages) return tags;
  return tags
    .map((t) => scrubInventedBrands(t, userText, false))
    .filter((t) => t.length >= 2);
}

// Modellnevek Supabase Secretből állíthatók, kódmódosítás nélkül
// válthatók (pl. a 2027-01-14-i modellmegszűnéskor):
//   supabase secrets set OPENAI_MODEL_FAST=<modell> OPENAI_MODEL_STRONG=<modell>
// FAST = szöveges kérés, STRONG = képes (vision) kérés. Üres/hiányzó
// érték esetén a jelenlegi alapmodell marad.
function openAiModel(envName: string, fallback: string): string {
  // typeof-őr: a fájl felső részét Node-os regressziós tesztek is
  // kiértékelik Deno nélkül, ott az alapmodellnek kell maradnia.
  const value = typeof Deno !== "undefined" ? Deno.env.get(envName)?.trim() : undefined;
  return value ? value : fallback;
}
const OPENAI_MODEL_FAST = openAiModel("OPENAI_MODEL_FAST", "gpt-4o-mini");
const OPENAI_MODEL_STRONG = openAiModel("OPENAI_MODEL_STRONG", "gpt-4o");

const ALLOWED_ORIGINS = new Set(["https://piacpro.hu", "https://www.piacpro.hu", "http://localhost:5173"]);
function corsFor(req: Request) {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://piacpro.hu",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
    "Vary": "Origin",
  };
}
function originAllowed(req: Request) {
  const origin = req.headers.get("Origin");
  return !origin || ALLOWED_ORIGINS.has(origin);
}
const hits = new Map<string, number[]>();
// AI heti keret rang szerint: Újonc egy ingyen próba, Aktív heti 1, Megbízható heti 10,
// Profi heti 30, Kiemelt heti 30, admin/tulajdonos korlátlan.
const AI_WEEKLY_QUOTA: Record<number, number> = { 1: 0, 2: 1, 3: 10, 4: 30, 5: 30 };
const RANK_TITLES: Record<number, string> = { 1: "Újonc", 2: "Aktív PiacPro tag", 3: "Megbízható PiacPro tag", 4: "Profi PiacPro tag", 5: "Kiemelt PiacPro tag" };
function deriveRankLevel(p: { total_sales?: number; total_reviews?: number; positive_ratio?: number }): number {
  const sales = Math.max(0, Math.floor(Number(p.total_sales ?? 0)));
  const reviews = Math.max(0, Math.floor(Number(p.total_reviews ?? 0)));
  const positive = Math.min(100, Math.max(0, Number(p.positive_ratio ?? 0)));
  if (sales >= 50 && positive >= 90) return 5;
  if (sales >= 50) return 4;
  if (sales >= 25) return 3;
  if (sales >= 5 && reviews >= 5) return 2;
  return 1;
}
interface AiGate { ok: boolean; status: number; error?: string; userId?: string; usageId?: string; quota?: number | null; used?: number; rankTitle?: string; trial?: boolean }
async function requireUser(req: Request): Promise<AiGate> {
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ") || auth.length < 40) return { ok: false, status: 401, error: "Bejelentkezés szükséges az AI használatához." };
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return { ok: false, status: 500, error: "Az AI szolgáltatás jelenleg nem elérhető." };
  const res = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, Apikey: anon } });
  if (!res.ok) return { ok: false, status: 401, error: "Bejelentkezés szükséges az AI használatához." };
  const user = await res.json().catch(() => null) as { id?: string } | null;
  if (!user?.id) return { ok: false, status: 401, error: "Bejelentkezés szükséges az AI használatához." };
  const now = Date.now();
  const recent = (hits.get(user.id) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) return { ok: false, status: 429, error: "Túl sok AI-kérés. Várj egy percet, majd próbáld újra." };
  recent.push(now); hits.set(user.id, recent);
  const svc = { Authorization: `Bearer ${service}`, Apikey: service };
  const profRes = await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=is_banned,is_admin,is_super_admin,role,total_sales,total_reviews,positive_ratio`, { headers: svc });
  const rows = profRes.ok ? await profRes.json().catch(() => []) : [];
  const profile = Array.isArray(rows) ? rows[0] : null;
  if (!profile || profile.is_banned) return { ok: false, status: 403, error: "Ehhez a fiókhoz az AI nem érhető el." };
  const rankLevel = deriveRankLevel(profile);
  const rankTitle = RANK_TITLES[rankLevel];
  const unlimited = profile.role === "owner" || profile.role === "admin" || profile.is_admin || profile.is_super_admin;
  if (unlimited) return { ok: true, status: 200, userId: user.id, quota: null, used: 0, rankTitle };
  const quota = AI_WEEKLY_QUOTA[rankLevel] ?? 0;
  if (quota <= 0) {
    // Újonc egy ingyen AI próba az első hirdetésre, fiókonként egyszer.
    // A részleges egyedi index (ai_usage_one_trial_idx) szerveroldalon
    // zárja ki a második próbát párhuzamos kérésnél is.
    const trialRes = await fetch(`${url}/rest/v1/ai_usage`, {
      method: "POST",
      headers: { ...svc, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ user_id: user.id, kind: "trial" }),
    });
    if (!trialRes.ok) {
      return { ok: false, status: 403, quota, used: 0, rankTitle, error: `Az ingyen AI próbádat már felhasználtad. ${rankTitle} rang után Aktív PiacPro tag rangtól (5 sikeres eladás és 5 értékelés) heti 1, Megbízható PiacPro tagtól heti 10 alkalommal használható az AI kitöltés.` };
    }
    const trialRows = await trialRes.json().catch(() => []);
    const trialId = Array.isArray(trialRows) ? trialRows[0]?.id : undefined;
    if (!trialId) return { ok: false, status: 503, error: "Az AI próba rögzítése most nem sikerült. Próbáld újra később." };
    return { ok: true, status: 200, userId: user.id, usageId: trialId, quota: 0, used: 1, rankTitle, trial: true };
  }
  // Atomi keretfoglalás: count+insert egy DB-tranzakcióban, advisory
  // lockkal (claim_ai_quota RPC, 20261221160000 migráció). Párhuzamos
  // kérések így nem léphetik túl a heti keretet.
  const claimRes = await fetch(`${url}/rest/v1/rpc/claim_ai_quota`, {
    method: "POST",
    headers: { ...svc, "Content-Type": "application/json" },
    body: JSON.stringify({ p_user_id: user.id, p_quota: quota }),
  });
  if (claimRes.ok) {
    const claimRows = await claimRes.json().catch(() => []);
    const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
    if (!claim?.usage_id) {
      return { ok: false, status: 429, quota, used: Number(claim?.used ?? quota), rankTitle, error: `Elfogytott a heti AI kereted (${rankTitle}: heti ${quota}). A keret gördülő 7 nap alatt töltődik vissza; magasabb ranggal nagyobb keret jár.` };
    }
    return { ok: true, status: 200, userId: user.id, usageId: claim.usage_id, quota, used: Number(claim.used ?? 1), rankTitle };
  }
  if (claimRes.status !== 404) {
    return { ok: false, status: 503, error: "Az AI keret ellenőrzése most nem sikerült. Próbáld újra később." };
  }
  // RPC még nincs élesítve (SQL-sor előtt): régi count+insert út, hogy az
  // AI ne álljon le; a migráció után az atomi út él.
  const since = new Date(now - 7 * 86_400_000).toISOString();
  const countRes = await fetch(`${url}/rest/v1/ai_usage?user_id=eq.${encodeURIComponent(user.id)}&kind=eq.quota&created_at=gte.${encodeURIComponent(since)}&select=id`, { headers: { ...svc, Prefer: "count=exact" } });
  if (!countRes.ok) return { ok: false, status: 503, error: "Az AI keret ellenőrzése most nem sikerült. Próbáld újra később." };
  const usedRows = await countRes.json().catch(() => []);
  const used = Array.isArray(usedRows) ? usedRows.length : 0;
  if (used >= quota) {
    return { ok: false, status: 429, quota, used, rankTitle, error: `Elfogytott a heti AI kereted (${rankTitle}: heti ${quota}). A keret gördülő 7 nap alatt töltődik vissza; magasabb ranggal nagyobb keret jár.` };
  }
  const insRes = await fetch(`${url}/rest/v1/ai_usage`, {
    method: "POST",
    headers: { ...svc, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ user_id: user.id, kind: "quota" }),
  });
  if (!insRes.ok) return { ok: false, status: 503, error: "Az AI keret rögzítése most nem sikerült. Próbáld újra később." };
  const insRows = await insRes.json().catch(() => []);
  const usageId = Array.isArray(insRows) ? insRows[0]?.id : undefined;
  return { ok: true, status: 200, userId: user.id, usageId, quota, used: used + 1, rankTitle };
}
async function refundUsage(usageId?: string, userId?: string) {
  if (!usageId || !userId) return;
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return;
  const svc = { Authorization: `Bearer ${service}`, Apikey: service };
  // Kanonikus út: refund_ai_quota RPC (csak saját, friss sort töröl).
  const rpcRes = await fetch(`${url}/rest/v1/rpc/refund_ai_quota`, {
    method: "POST",
    headers: { ...svc, "Content-Type": "application/json" },
    body: JSON.stringify({ p_usage_id: usageId, p_user_id: userId }),
  }).catch(() => null);
  if (rpcRes?.ok) return;
  // RPC még nincs élesítve (migráció előtt): közvetlen DELETE, szintén
  // csak a saját sorra szűrve, hogy a refund addig is működjön.
  await fetch(`${url}/rest/v1/ai_usage?id=eq.${encodeURIComponent(usageId)}&user_id=eq.${encodeURIComponent(userId)}`, {
    method: "DELETE", headers: svc,
  }).catch(() => null);
}

Deno.serve(async (req: Request) => {
  const corsHeaders = corsFor(req);
  if (!originAllowed(req)) return new Response(JSON.stringify({ error: "Nem engedélyezett eredet." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Csak POST kérés fogadható." }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  let authCheck: AiGate | null = null;
  try {
    authCheck = await requireUser(req);
    if (!authCheck.ok) {
      return new Response(JSON.stringify({ error: authCheck.error }), { status: authCheck.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) {
      await refundUsage(authCheck.usageId, authCheck.userId);
      return new Response(
        JSON.stringify({ error: "Az AI szolgáltatás jelenleg nem elérhető." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = (await req.json().catch(() => null)) as RequestBody | null;
    if (!body || typeof body !== "object") {
      await refundUsage(authCheck.usageId, authCheck.userId);
      return new Response(JSON.stringify({ error: "Érvénytelen kérés." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const userText = typeof body.userText === "string" ? body.userText.trim().slice(0, 2000) : "";
    const rawImages = Array.isArray(body.imageBase64List) ? body.imageBase64List.slice(0, 4) : [];
    const imageBase64List = rawImages.filter(
      (v): v is string => typeof v === "string" && v.length > 0 && v.length <= 3_000_000,
    );
    const MODES = ["generate", "scam_check", "price_estimate", "categorize", "moderate"] as const;
    const mode = MODES.includes(body.mode as typeof MODES[number]) ? body.mode : "generate";

    if (!userText && imageBase64List.length === 0) {
      await refundUsage(authCheck.usageId, authCheck.userId);
      return new Response(
        JSON.stringify({ error: "Szöveg vagy kép szükséges." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const HUNGARIAN_CATEGORIES = [
      "Elektronika", "Mobiltelefon", "Tablet", "Számítógép és laptop", "PC alkatrész", "TV és hangtechnika", "Fotó és videó", "Okosóra és viselhető", "Elektronikai tartozék", "Gaming", "PlayStation", "Xbox", "Nintendo", "PC játék", "Gaming kiegészítő", "Otthon és kert", "Bútor", "Nagy háztartási gép", "Kis háztartási gép", "Konyha és étkezés", "Lakástextil és dekoráció", "Kert és kültér", "Szerszám és barkács", "Építőanyag", "Fűtés és klíma", "Jármű", "Személyautó", "Motor és robogó", "Kerékpár", "E-bike és roller", "Járműalkatrész", "Utánfutó, lakókocsi, hajó", "Haszonjármű", "Divat", "Női ruházat", "Férfi ruházat", "Cipő", "Táska és kiegészítő", "Ékszer és óra", "Szépségápolás", "Baba és gyerek", "Baba felszerelés", "Gyerekruha", "Gyerekjáték", "Babakocsi és gyerekülés", "Iskolai felszerelés", "Sport és szabadidő", "Fitnesz és edzőgép", "Labdajáték", "Téli sport", "Vízi sport", "Kemping és túra", "Horgászat és vadászat", "Hobbi és gyűjtés", "Könyv", "Hangszer", "Film és zene", "Társasjáték és puzzle", "Gyűjtemény és régiség", "Kézműves és művészet", "Állat", "Kutya", "Macska", "Kisállat", "Haszonállat", "Állatfelszerelés és táp", "Mezőgazdaság és termelő", "Zöldség és gyümölcs", "Méz és házi készítmény", "Növény és vetőmag", "Mezőgazdasági gép", "Tűzifa és tüzelő", "Ingatlan", "Ház", "Lakás", "Telek és föld", "Kiadó ingatlan", "Garázs és tároló", "Szolgáltatás", "Otthoni szolgáltatás", "Szállítás és költöztetés", "Szépség és egészség", "Oktatás és korrepetálás", "IT és online szolgáltatás", "Rendezvény és fotózás", "Egészség", "Gyógyászati segédeszköz", "Vitamin és étrend-kiegészítő", "Mozgást segítő eszköz", "Élelmiszer és ital", "Kamra és tartós élelmiszer", "Ital", "Édesség és sütemény", "Egyéb", "Jegy és belépő", "Utalvány és ajándékkártya", "Egyéb apróság"
    ];

    // Build messages for GPT
    const systemPrompt = mode === "scam_check"
      ? `Te egy magyar piactér scam-detektáló AI asszisztense vagy. Elemezd a hirdetést és döntsd el, hogy gyanús-e. Válaszolj JSON-ban: { "scamRisk": "low"|"medium"|"high", "scamReasons": ["ok1", "ok2"] }`
      : `Te egy magyar online piactér (PiacPro) hirdetésíró AI asszisztense vagy.
A felhasználó megad egy rövid leírást egy termékről (és esetleg képeket), te pedig generálsz egy vonzó, valódi hirdetést.

FONTOS SZABÁLYOK:
- Minden szöveget MAGYARUL írj
- A cím legyen figyelemfelkeltő, tömör (max 80 karakter)
- A leírás legyen részletes, őszinte, legalább 3-4 mondatos
- A kategória az alábbiak egyike legyen: ${HUNGARIAN_CATEGORIES.join(", ")}
- A tagek legyenek releváns magyar szavak (max 8 db)
- ÁRAT SOSE TALÁLJ KI: suggestedPrice csak akkor lehet szám, ha a felhasználó a szövegében kifejezetten megadta az árat Ft-ban/forintban, és ilyenkor pontosan azt az értéket add vissza változtatás nélkül. Ha a felhasználó nem adott meg árat, suggestedPrice kötelezően null — akkor is, ha a termék piaci értékét meg tudnád becsülni, és akkor is, ha kép alapján egyértelműnek tűnik. Becsült árat a leírásba se írj bele.
- TÉNYET SE TALÁLJ KI: állapotot, hibát, kopást, nyomot, karcot, tartozékot, garanciát, kort, márkát, típust csak akkor írj, ha a felhasználó megadta vagy a képen egyértelműen látszik. MÁRKÁT SOSE TALÁLJ KI: kép nélkül márkanevet csak a felhasználó szövegéből vehetsz át, termékfajtából (pl. telefon, kanapé, autó) márkára következtetni tilos. Amit nem tudsz, hagyd ki; ne írj helyette feltételezést (pl. „nyomokkal”, „hibátlan”, „garanciális”).
- Az SEO szöveg max 160 karakter, tartalmazza a főbb kulcsszavakat

Válaszolj KIZÁRÓLAG valid JSON-ban, így:
{
  "title": "...",
  "description": "...",
  "category": "...",
  "tags": ["tag1", "tag2"],
  "suggestedPrice": null,
  "seoText": "..."
}`;

    // Build content array for user message
    const userContent: Array<{ type: string; text?: string; image_url?: { url: string } }> = [];

    if (userText) {
      userContent.push({ type: "text", text: `Termék leírása: ${userText}` });
    }

    // Add images if provided (GPT-4o vision)
    for (const raw of imageBase64List) {
      const match = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s);
      const mime = match ? match[1] : "image/jpeg";
      const b64 = (match ? match[2] : raw).replace(/\s/g, "");
      if (!/^[A-Za-z0-9+/=]+$/.test(b64)) continue;
      userContent.push({
        type: "image_url",
        image_url: { url: `data:${mime};base64,${b64}` },
      });
    }

    if (userContent.length === 0) {
      // Csak érvénytelen képek érkeztek: kvóta nem éghet el.
      await refundUsage(authCheck.usageId, authCheck.userId);
      return new Response(
        JSON.stringify({ error: "Szöveg vagy érvényes kép szükséges." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: imageBase64List.length > 0 ? OPENAI_MODEL_STRONG : OPENAI_MODEL_FAST,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
        max_tokens: 800,
        temperature: 0.7,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!openAIResponse.ok) {
      await refundUsage(authCheck.usageId, authCheck.userId);
      const errText = await openAIResponse.text();
      console.error("OpenAI error:", errText);
      let errDetail = "Az AI generálás sikertelen volt. Próbáld újra!";
      try {
        const errJson = JSON.parse(errText);
        const code = errJson?.error?.code;
        const msg = errJson?.error?.message;
        // A szolgáltatói hiba részlete (kulcs/kredit) nem a felhasználóra tartozik.
        if (code || msg) errDetail = "Az AI szolgáltatás jelenleg nem elérhető. Próbáld újra később.";
      } catch { /* ignore */ }
      return new Response(
        JSON.stringify({ error: errDetail, status: openAIResponse.status }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const openAIData = await openAIResponse.json();
    const rawContent = openAIData.choices?.[0]?.message?.content ?? "{}";

    let result: AIListingResult;
    try {
      result = JSON.parse(rawContent);
    } catch {
      await refundUsage(authCheck.usageId, authCheck.userId);
      return new Response(
        JSON.stringify({ error: "Érvénytelen AI válasz. Próbáld újra!" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const clean: AIListingResult = {
      title: scrubInventedBrands(String(result.title ?? ""), userText, imageBase64List.length > 0).slice(0, 100),
      description: scrubInventedBrands(String(result.description ?? ""), userText, imageBase64List.length > 0).slice(0, 4000),
      category: HUNGARIAN_CATEGORIES.includes(result.category) ? result.category : "Egyéb",
      tags: scrubInventedBrandTags(Array.isArray(result.tags) ? result.tags.filter((x) => typeof x === "string").slice(0, 8).map((x) => x.slice(0, 40)) : [], userText, imageBase64List.length > 0),
      suggestedPrice: resolveSuggestedPrice(mode ?? "generate", userText, result.suggestedPrice),
      seoText: scrubInventedBrands(String(result.seoText ?? ""), userText, imageBase64List.length > 0).slice(0, 160),
      scamRisk: ["low", "medium", "high"].includes(result.scamRisk ?? "") ? result.scamRisk : undefined,
      scamReasons: Array.isArray(result.scamReasons) ? result.scamReasons.filter((x) => typeof x === "string").slice(0, 8).map((x) => x.slice(0, 200)) : undefined,
    };
    return new Response(JSON.stringify({ data: clean, aiQuota: { rankTitle: authCheck.rankTitle, quota: authCheck.quota ?? null, used: authCheck.used ?? 0, trial: authCheck.trial === true, remaining: authCheck.trial ? 0 : authCheck.quota == null ? null : Math.max(0, authCheck.quota - (authCheck.used ?? 0)) } }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (err) {
    console.error("Edge function error:", err);
    await refundUsage(authCheck?.usageId, authCheck?.userId);
    return new Response(
      JSON.stringify({ error: "Szerverhiba történt. Próbáld újra!" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
