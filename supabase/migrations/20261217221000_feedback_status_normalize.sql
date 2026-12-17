-- PiacPro: feedback státuszértékek normalizálása (2026-12-17).
-- A régi check nem engedte a 'reviewed' értéket, amit az Admin és az
-- Ötletfal használ; a 'reviewing' régi sorok miatt továbbra is érvényes.
-- Idempotens, adatot nem töröl. Futtatás csak külön jóváhagyással.

begin;

alter table public.feedback
  add column if not exists status text not null default 'new';

do $$
declare r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'feedback'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
      and (
        pg_get_constraintdef(c.oid) ilike '%reviewing%'
        or pg_get_constraintdef(c.oid) ilike '%reviewed%'
        or pg_get_constraintdef(c.oid) ilike '%planned%'
      )
      and c.conname <> 'feedback_status_piacpro_check'
  loop
    execute format('alter table public.feedback drop constraint if exists %I', r.conname);
  end loop;

  if not exists (
    select 1 from pg_constraint
    where conname = 'feedback_status_piacpro_check'
      and conrelid = 'public.feedback'::regclass
  ) then
    alter table public.feedback
      add constraint feedback_status_piacpro_check
      check (status in ('new', 'reviewed', 'reviewing', 'planned', 'done', 'rejected'))
      not valid;
  end if;
end $$;

commit;
