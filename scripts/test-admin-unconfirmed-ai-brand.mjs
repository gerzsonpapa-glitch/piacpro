import { readFileSync } from "node:fs";
const edge = readFileSync("supabase/functions/ai-listing-assistant/index.ts", "utf8");
const admin = readFileSync("src/pages/AdminPage.tsx", "utf8");
const mig = readFileSync("supabase/migrations/20261221140000_admin_unconfirmed_registrations.sql", "utf8");
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}`); };

// Extract pure guard functions and run them for real.
const start = edge.indexOf("function parseExplicitHufPrice");
const end = edge.indexOf("const ALLOWED_ORIGINS");
const src = edge.slice(start, end)
  .replace("(text: string): number | null", "(text)")
  .replace("(mode: string, userText: string, modelPrice: unknown): number | null", "(mode, userText, modelPrice)")
  .replace(/: string\[\]/g, "").replace(/: Record<string, string\[\]>/g, "")
  .replace(/\((\w+): string\)/g, "($1)")
  .replace("(brand: string, normalizedUserText: string): boolean", "(brand, normalizedUserText)")
  .replace("(text: string, userText: string, hasImages: boolean): string", "(text, userText, hasImages)")
  .replace("(tags: string[], userText: string, hasImages: boolean): string[]", "(tags, userText, hasImages)")
  .replace(/\)\s*:\s*(string|boolean|string\[\])\s*\{/g, ") {")
  .replace(/: (string|boolean|unknown)(?=[,)])/g, "");
const { scrubInventedBrands, scrubInventedBrandTags } =
  new Function(`${src}; return { scrubInventedBrands, scrubInventedBrandTags };`)();

check("invented Samsung removed, no image",
  scrubInventedBrands("Samsung Galaxy telefon eladó", "használt telefon eladó", false) === "telefon eladó");
check("brand given by user kept",
  scrubInventedBrands("Samsung telefon eladó", "Samsung telefon, jó állapot", false) === "Samsung telefon eladó");
check("accent/case-insensitive user brand kept",
  scrubInventedBrands("Škoda Octavia eladó", "skoda octavia elado", false) === "Škoda Octavia eladó");
check("PS5 alias allows PlayStation",
  scrubInventedBrands("PlayStation konzol eladó", "PS5 konzol eladó", false) === "PlayStation konzol eladó");
check("invented brand with Hungarian suffix removed",
  scrubInventedBrands("Suzukival jártam, autó eladó", "autó eladó", false) === "jártam, autó eladó");
check("image present: brand may be visible, kept",
  scrubInventedBrands("Samsung telefon eladó", "telefon eladó", true) === "Samsung telefon eladó");
check("ordinary word containing brand letters untouched",
  scrubInventedBrands("Fordulatos történet könyv", "könyv eladó", false) === "Fordulatos történet könyv");
check("invented brand tag dropped, real tag kept",
  JSON.stringify(scrubInventedBrandTags(["samsung", "telefon"], "telefon eladó", false)) === JSON.stringify(["telefon"]));
check("prompt forbids invented brand", edge.includes("MÁRKÁT SOSE TALÁLJ KI"));
check("brand scrub wired into title/description/tags/seo",
  (edge.match(/scrubInventedBrand/g) || []).length >= 6);

check("migration RPC moderator-gated, unconfirmed only",
  mig.includes("get_unconfirmed_registrations") && mig.includes("public.is_moderator()") && mig.includes("email_confirmed_at is null"));
check("migration full email admin-only, masked otherwise",
  mig.includes("case when public.is_admin() then u.email else null end") && mig.includes("'***@'"));
check("migration exposes no password/token",
  !/encrypted_password|confirmation_token|recovery_token|password/.test(mig.replace(/--.*$/gm, "")));
check("migration read-only, check value present",
  !/\b(insert|update|delete)\b/i.test(mig.replace(/--.*$/gm, "")) && mig.includes("unconfirmed_registrations_rpc = 1"));
check("admin loads and shows unconfirmed block",
  admin.includes("get_unconfirmed_registrations") && admin.includes("Megerősítésre váró regisztrációk"));
check("admin honest when migration missing",
  admin.includes("20261221140000_admin_unconfirmed_registrations.sql migrációt"));
console.log(`admin-unconfirmed-ai-brand: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
