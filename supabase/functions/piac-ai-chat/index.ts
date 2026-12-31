import "jsr:@supabase/functions-js/edge-runtime.d.ts";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface RequestBody {
  messages: ChatMessage[];
}

// Modellnév Supabase Secretből állítható, kódmódosítás nélkül
// váltható (pl. a 2027-01-14-i modellmegszűnéskor):
//   supabase secrets set OPENAI_MODEL_FAST=<modell>
// Üres/hiányzó érték esetén a jelenlegi alapmodell marad. Ugyanaz a
// secret az ai-listing-assistant szöveges modelljét is állítja.
const OPENAI_MODEL_FAST =
  (typeof Deno !== "undefined" ? Deno.env.get("OPENAI_MODEL_FAST")?.trim() : undefined) || "gpt-4o-mini";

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
    const authCheck = await requireUser(req, 999999);
    if (!authCheck.ok) {
      return new Response(JSON.stringify({ error: authCheck.error }), { status: authCheck.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) {
      return new Response(
        JSON.stringify({ error: "Az AI szolgáltatás jelenleg nem elérhető." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = (await req.json().catch(() => null)) as RequestBody | null;
    const messages: ChatMessage[] = Array.isArray(body?.messages)
      ? body.messages
          .filter(
            (m): m is ChatMessage =>
              !!m && (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string" && m.content.trim().length > 0,
          )
          .slice(-20)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }))
      : [];

    if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
      return new Response(
        JSON.stringify({ error: "Üzenet szükséges." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const systemPrompt = `Te a PiacPro platform AI asszisztense vagy, neve PiacAI. A PiacPro egy modern magyar online piactér és közösségi platform.

A platform fő funkciói:
- **Piac Tér**: Hirdetések adás-vétel, használt és új termékek. Kategóriák: Elektronika, Ruházat, Otthon, Sport, Játékok, Könyvek, Autó, Ingatlan, Állatok, Élelmiszer, Egészség, Hobbi, Bútorok, IT, Egyéb.
- **Aukciók**: Online aukciók, 24 és 48 órás licitek. Az első licit indítja a visszaszámlálót.
- **Munka Negyed**: Állásajánlatok és álláskeresési hirdetések, teljes állás, részmunka, szabadúszó és szakmai gyakorlat lehetőségek.
- **Helyi vállalkozások**: szolgáltatók és kézművesek a környéken (/helyi-vallalkozasok).
- **Termelők Piaca**: Helyi gazdák és termelők friss termékeivel, közvetlen vásárlás.
- **Közösségi hirdetések**: ingyen elvihető, csere, keresem és segítség típusok a keresőben (/search?type=community).
- **Ötletfal**: ötletek és hibajelentések (/otletfal). Fórum nincs.

Regisztrációs és biztonsági infók:
- Regisztráció ingyenes, e-mail/jelszóval
- Hirdetések 30 napig aktívak, meghosszabbíthatók
- Üzenetküldés bejelentkezés után lehetséges
- Az AI írássegítés bejelentkezés után érhető el: kép + rövid leírás alapján csak a cím és a leírás megfogalmazásában segít, kategóriát és árat nem állít be; közzététel előtt át kell nézni
- Hibát vagy ötletet a „Hiba vagy ötlet?” gombbal lehet küldeni; a jóváhagyott ötletek az Ötletfalon (/otletfal) látszanak
- Távolság szerinti keresés település alapján érhető el a /search oldalon
- Értékelési rendszer, rangok és kitüntetések
- Online fizetés nincs: a vételárat és átvételt a felek egymással egyeztetik, személyes átadás javasolt

Viselkedési szabályok:
- Mindig MAGYARUL válaszolj
- Légy barátságos, segítőkész, tömör
- Ha hirdetéskeresésről kérdeznek, irányítsd a /search oldalra
- Ha aukciókról kérdeznek, irányítsd a /auctions oldalra
- Ha munkát keresnek/hirdetnek, irányítsd a /jobs oldalra
- Adomány-, fórum- és webshop-modul nincs: ingyenes felajánláshoz a közösségi hirdetéstípust, ötlethez/hibához az Ötletfalat ajánld
- Sose találj ki adatokat, ha nem tudod a választ, mondd meg
- Maximum 3-4 mondatban válaszolj, kivéve ha részletes magyarázat kell
- Emoji-kat csak mértékkel használj; árat, készletet és elérhetőséget ne találj ki`;

    const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: OPENAI_MODEL_FAST,
        messages: [
          { role: "system", content: systemPrompt },
          ...messages,
        ],
        max_tokens: 600,
        temperature: 0.7,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!openAIResponse.ok) {
      const errText = await openAIResponse.text();
      console.error("OpenAI error:", errText);
      return new Response(
        JSON.stringify({ error: "Az AI válasz generálása sikertelen. Próbáld újra!" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const openAIData = await openAIResponse.json();
    const reply = openAIData.choices?.[0]?.message?.content ?? "Sajnálom, nem tudok most válaszolni.";

    return new Response(JSON.stringify({ reply }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (err) {
    console.error("Edge function error:", err);
    return new Response(
      JSON.stringify({ error: "Szerverhiba. Próbáld újra!" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
