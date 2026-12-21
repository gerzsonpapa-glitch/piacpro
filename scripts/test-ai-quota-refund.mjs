import { readFileSync } from "node:fs";
const s = readFileSync("supabase/functions/ai-listing-assistant/index.ts", "utf8");
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}`); };
// Every early error return after quota claim must refund first.
check("authCheck hoisted for catch refund", s.includes("let authCheck: AiGate | null = null;"));
check("empty text+image refunds", /!userText && imageBase64List\.length === 0\) \{\s+await refundUsage\(authCheck\.usageId, authCheck\.userId\);/.test(s));
check("invalid-images-only refunds, no placeholder text", s.includes("Szöveg vagy érvényes kép szükséges.") && !s.includes("Nincs megadva leírás."));
check("outer catch refunds", /catch \(err\) \{[^}]*await refundUsage\(authCheck\?\.usageId, authCheck\?\.userId\);/s.test(s));
check("missing OpenAI key refunds", (s.match(/refundUsage\(authCheck\.usageId, authCheck\.userId\)/g) || []).length >= 6);
check("quota map Aktív1 Megbízható10 Profi30 Kiemelt30", s.includes("{ 1: 0, 2: 1, 3: 10, 4: 30, 5: 30 }"));
console.log(`ai-quota-refund: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
