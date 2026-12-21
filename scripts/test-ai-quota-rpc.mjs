import { readFileSync } from "node:fs";
const sql = readFileSync("supabase/migrations/20261221160000_ai_quota_claim_refund_rpc.sql", "utf8");
const fix = readFileSync("supabase/migrations/20261221170000_ai_quota_uuid_usage_id_fix.sql", "utf8");
const edge = readFileSync("supabase/functions/ai-listing-assistant/index.ts", "utf8");
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}`); };

// Migráció: kanonikus claim/refund pár + régi név wrapperként.
check("claim_ai_quota létezik", sql.includes("create or replace function public.claim_ai_quota(p_user_id uuid, p_quota integer)"));
check("refund_ai_quota létezik", sql.includes("create or replace function public.refund_ai_quota(p_usage_id uuid, p_user_id uuid)"));
check("claim_ai_usage wrapper megmarad", /create or replace function public\.claim_ai_usage[\s\S]*?select \* from public\.claim_ai_quota/.test(sql));
check("claim atomi advisory lockkal", sql.includes("pg_advisory_xact_lock(hashtext('ai_usage:' || p_user_id::text))"));
check("claim gördülő 7 nap, csak quota sor", sql.includes("kind = 'quota'") && sql.includes("now() - interval '7 days'"));
check("claim keretkimerülésnél null usage_id", sql.includes("if v_used >= v_quota then") && sql.includes("return query select null::uuid, v_used;"));
check("refund csak saját friss sort töröl", sql.includes("user_id = p_user_id") && sql.includes("created_at >= now() - interval '1 day'"));
check("refund null bemenetre false", sql.includes("if p_usage_id is null or p_user_id is null then"));
check("csak service_role hívhatja", (sql.match(/grant execute on function public\.(claim_ai_quota|refund_ai_quota|claim_ai_usage)[^;]*to service_role;/g) || []).length === 3
  && (sql.match(/revoke all on function public\.(claim_ai_quota|refund_ai_quota|claim_ai_usage)[\s\S]*?from public, anon, authenticated;/g) || []).length === 3);
check("idempotens tábla/oszlop/index", sql.includes("create table if not exists public.ai_usage")
  && sql.includes("add column if not exists kind")
  && sql.includes("ai_usage_one_trial_idx"));
check("ellenőrző érték ai_quota_rpc = 3", sql.includes("as ai_quota_rpc;") && sql.includes("várt ai_quota_rpc = 3"));
check("pgrst reload", sql.includes("notify pgrst, 'reload schema';"));

// Edge Function bekötés.
check("edge claim_ai_quota RPC-t hív", edge.includes("/rest/v1/rpc/claim_ai_quota"));
check("edge refund_ai_quota RPC-t hív userrel", edge.includes("/rest/v1/rpc/refund_ai_quota")
  && edge.includes("p_usage_id: usageId, p_user_id: userId"));
check("refund fallback migráció előtt saját sorra szűrve", edge.includes("ai_usage?id=eq.${encodeURIComponent(usageId)}&user_id=eq.${encodeURIComponent(userId)}"));
check("minden refund hívás userId-t is ad", (edge.match(/refundUsage\(authCheck\??\.usageId, authCheck\??\.userId\)/g) || []).length >= 7
  && !/refundUsage\(authCheck\??\.usageId\)/.test(edge));
check("claim 404 fallback megmarad", edge.includes("claimRes.status !== 404"));


// uuid usage_id javító migráció (20261221170000).
check("fix: régi RPC-k drop előbb", fix.indexOf("drop function if exists public.claim_ai_usage") < fix.indexOf("create function public.claim_ai_quota"));
check("fix: nem-uuid id cseréje sorvesztés nélkül", fix.includes("add column if not exists id_uuid uuid") && fix.includes("rename column id_uuid to id") && !/delete from public\.ai_usage\s*;/i.test(fix));
check("fix: PK újraépítve uuid id-ra", fix.includes("add primary key (id)") && fix.includes("alter column id set default gen_random_uuid()"));
check("fix: usage_id uuid visszatérés mindkét claimen", (fix.match(/returns table \(usage_id uuid, used integer\)/g) || []).length === 2);
check("fix: refund uuid paraméterek", fix.includes("create function public.refund_ai_quota(p_usage_id uuid, p_user_id uuid)"));
check("fix: csak service_role", (fix.match(/grant execute on function public\.(claim_ai_quota|refund_ai_quota|claim_ai_usage)[^;]*to service_role;/g) || []).length === 3);
check("fix: ellenőrző érték ai_quota_uuid_fix = 4", fix.includes("as ai_quota_uuid_fix;") && fix.includes("várt ai_quota_uuid_fix = 4"));
check("fix: tranzakció + pgrst reload", fix.includes("begin;") && fix.includes("commit;") && fix.includes("notify pgrst, 'reload schema';"));

console.log(`ai-quota-rpc: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
