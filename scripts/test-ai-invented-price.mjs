import { readFileSync } from "node:fs";
const edge = readFileSync("supabase/functions/ai-listing-assistant/index.ts", "utf8");
const create = readFileSync("src/pages/CreateListingPage.tsx", "utf8");
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}`); };

// Extract the pure guard functions from the edge source and run them for real.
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
const resolveSuggestedPrice = new Function(`${src}; return resolveSuggestedPrice;`)();

const sofa = "használt fekete műbőr kanapé, 200x100 cm, jó állapot, Kesztölc, személyes átvétel";
check("no price given + model invents 30000 -> null", resolveSuggestedPrice("generate", sofa, 30000) === null);
check("explicit 1100 Ft kept exactly, model 1086 ignored", resolveSuggestedPrice("generate", "kanapé 1100 Ft", 1086) === 1100);
check("explicit 30 ezer Ft parsed", resolveSuggestedPrice("generate", "kanapé 30 ezer Ft", 25000) === 30000);
check("size/count is not a price", resolveSuggestedPrice("generate", "200x100 cm, 2 db", 5000) === null);
check("price_estimate may estimate", resolveSuggestedPrice("price_estimate", sofa, 30000) === 30000);
check("price_estimate explicit price wins", resolveSuggestedPrice("price_estimate", "kanapé 1100 Ft", 30000) === 1100);
check("categorize/moderate/scam_check never price", ["categorize", "moderate", "scam_check"].every((m) => resolveSuggestedPrice(m, sofa, 30000) === null));
check("invalid model price -> null", resolveSuggestedPrice("price_estimate", sofa, "30000") === null && resolveSuggestedPrice("price_estimate", sofa, -5) === null);
check("prompt forbids invented price", edge.includes("ÁRAT SOSE TALÁLJ KI") && edge.includes("suggestedPrice kötelezően null"));
check("prompt forbids invented facts", edge.includes("TÉNYET SE TALÁLJ KI"));
check("JSON example does not anchor a price", edge.includes('"suggestedPrice": null,') && !edge.includes('"suggestedPrice": 12000'));
check("server guard wired into response", edge.includes('suggestedPrice: resolveSuggestedPrice(mode ?? "generate", userText, result.suggestedPrice)'));
check("frontend never auto-fills AI price", !create.includes("r.suggestedPrice") && create.includes("parseExplicitHufPrice(aiShortText)"));
console.log(`ai-invented-price: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
