import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n += 1; };

const sql = read('supabase/migrations/20261219370000_idea_delete.sql');
ok(sql.includes('create or replace function public.delete_idea'), 'delete_idea RPC');
ok(sql.includes('public.is_admin() or v_row.user_id = v_uid'), 'admin or author only');
ok(sql.includes("coalesce(v_row.category, v_row.type) <> 'idea'"), 'idea only');
ok(sql.includes('is_banned'), 'banned blocked');
ok(sql.includes('moderation_audit_log') && sql.includes("'feedback_deleted'"), 'audit log');
ok(sql.includes('idea_delete_logged'), 'no double audit');
ok(sql.includes('revoke all on function public.delete_idea(uuid) from public, anon'), 'anon revoked');
ok(sql.includes('as idea_delete'), 'check value');

const lib = read('src/lib/ideaWall.ts');
ok(lib.includes('canDeleteIdea') && lib.includes("role === 'owner' || role === 'admin'"), 'canDelete helper');
ok(lib.includes("supabase.rpc('delete_idea'"), 'rpc call');

const page = read('src/pages/IdeaWallPage.tsx');
ok(page.includes('canDeleteIdea(idea, user?.id, profile?.role)'), 'wall button gated');
ok(page.includes('Biztosan törlöd ezt az ötletet?'), 'wall confirm');
ok(page.includes('auditnaplóba kerül'), 'wall audit note');

const admin = read('src/pages/AdminPage.tsx');
ok(admin.includes('deleteIdeaAdmin') && admin.includes("supabase.rpc('delete_idea'"), 'admin delete');
ok(admin.includes('Ötlet törlése'), 'admin button');

console.log(`test-idea-delete: ${n} PASS`);
