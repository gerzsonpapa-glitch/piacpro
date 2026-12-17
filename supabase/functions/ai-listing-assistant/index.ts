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
async function requireUser(req: Request, minAccountDays: number): Promise<{ ok: boolean; status: number; error?: string }> {
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ") || auth.length < 40) return { ok: false, status: 401, error: "Bejelentkezés szükséges az AI használatához." };
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return { ok: false, status: 500, error: "Az AI szolgáltatás jelenleg nem elérhető." };
  const res = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, Apikey: anon } });
  if (!res.ok) return { ok: false, status: 401, error: "Bejelentkezés szükséges az AI használatához." };
  const user = await res.json().catch(() => null) as { id?: string; created_at?: string } | null;
  if (!user?.id) return { ok: false, status: 401, error: "Bejelentkezés szükséges az AI használatához." };
  const now = Date.now();
  const recent = (hits.get(user.id) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) return { ok: false, status: 429, error: "Túl sok AI-kérés. Várj egy percet, majd próbáld újra." };
  recent.push(now); hits.set(user.id, recent);
  const profRes = await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=is_banned,is_admin,is_super_admin,ai_access`, {
    headers: { Authorization: `Bearer ${service}`, Apikey: service },
  });
  const rows = profRes.ok ? await profRes.json().catch(() => []) : [];
  const profile = Array.isArray(rows) ? rows[0] : null;
  if (!profile || profile.is_banned) return { ok: false, status: 403, error: "Ehhez a fiókhoz az AI nem érhető el." };
  const ageDays = user.created_at ? (now - Date.parse(user.created_at)) / 86_400_000 : 0;
  if (!(profile.ai_access || profile.is_admin || profile.is_super_admin || ageDays >= minAccountDays)) {
    return { ok: false, status: 403, error: "Az AI használatához jogosultság vagy régebbi fiók szükséges." };
  }
  return { ok: true, status: 200 };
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

  try {
    const authCheck = await requireUser(req, 90);
    if (!authCheck.ok) {
      return new Response(JSON.stringify({ error: authCheck.error }), { status: authCheck.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) {
      return new Response(
        JSON.stringify({ error: "OpenAI API kulcs nincs konfigurálva." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = (await req.json().catch(() => null)) as RequestBody | null;
    if (!body || typeof body !== "object") {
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
      return new Response(
        JSON.stringify({ error: "Szöveg vagy kép szükséges." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const HUNGARIAN_CATEGORIES = [
      "Elektronika", "Ruházat és divat", "Otthon és kert", "Sport és szabadidő",
      "Játékok és gyerekfelszerelés", "Könyvek, filmek, zene", "Autó és motor",
      "Ingatlan", "Állatok és állatfelszerelés", "Élelmiszer és ital",
      "Egészség és szépség", "Hobbi és gyűjtők", "Bútorok és lakberendezés",
      "Számítógép és IT", "Egyéb"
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
- Az ajánlott ár Ft-ban legyen, reális piaci értéken (ha nem tudod, null legyen)
- Az SEO szöveg max 160 karakter, tartalmazza a főbb kulcsszavakat

Válaszolj KIZÁRÓLAG valid JSON-ban, így:
{
  "title": "...",
  "description": "...",
  "category": "...",
  "tags": ["tag1", "tag2"],
  "suggestedPrice": 12000,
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
      userContent.push({ type: "text", text: "Nincs megadva leírás." });
    }

    const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: imageBase64List.length > 0 ? "gpt-4o" : "gpt-4o-mini",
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
      const errText = await openAIResponse.text();
      console.error("OpenAI error:", errText);
      let errDetail = "Az AI generálás sikertelen volt. Próbáld újra!";
      try {
        const errJson = JSON.parse(errText);
        const code = errJson?.error?.code;
        const msg = errJson?.error?.message;
        if (code === "invalid_api_key") errDetail = "Érvénytelen OpenAI API kulcs.";
        else if (code === "insufficient_quota") errDetail = "Nincs elég OpenAI kredit.";
        else if (msg) errDetail = "Az AI szolgáltatás hibát jelzett. Próbáld újra később.";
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
      return new Response(
        JSON.stringify({ error: "Érvénytelen AI válasz. Próbáld újra!" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const clean: AIListingResult = {
      title: String(result.title ?? "").slice(0, 100),
      description: String(result.description ?? "").slice(0, 4000),
      category: HUNGARIAN_CATEGORIES.includes(result.category) ? result.category : "Egyéb",
      tags: Array.isArray(result.tags) ? result.tags.filter((x) => typeof x === "string").slice(0, 8).map((x) => x.slice(0, 40)) : [],
      suggestedPrice:
        typeof result.suggestedPrice === "number" && Number.isFinite(result.suggestedPrice) && result.suggestedPrice > 0 && result.suggestedPrice <= 100_000_000
          ? Math.round(result.suggestedPrice)
          : null,
      seoText: String(result.seoText ?? "").slice(0, 160),
      scamRisk: ["low", "medium", "high"].includes(result.scamRisk ?? "") ? result.scamRisk : undefined,
      scamReasons: Array.isArray(result.scamReasons) ? result.scamReasons.filter((x) => typeof x === "string").slice(0, 8).map((x) => x.slice(0, 200)) : undefined,
    };
    return new Response(JSON.stringify({ data: clean }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (err) {
    console.error("Edge function error:", err);
    return new Response(
      JSON.stringify({ error: "Szerverhiba történt. Próbáld újra!" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
