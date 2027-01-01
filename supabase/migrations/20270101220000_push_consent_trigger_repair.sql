-- PiacPro push hozzájárulás-javítás (2027-01-01).
--
-- Tünet (Vörös telefonja): felület „Push állapota: bekapcsolva",
-- tesztjelzés mégis „push nincs bekapcsolva", telefon nem csipog.
-- Ok: frontend állapot = push_enabled + eszköz-feliratkozás, backend
-- enqueue/sender viszont push_consent_at-ot is megkövetel
-- (no_push_consent). A consent-bélyegző trigger
-- (20261217200000 / 20261221130000) élő sémában hiányzik, a
-- 20270101193000 javító migráció oszlopot pótolt, triggert nem.
-- Így push_enabled=true mellett push_consent_at üres maradhatott.
--
-- Ez a migráció újra futtatható, adatot nem töröl, értesítést nem küld.
-- Backfill csak olyan sort érint, ahol a felhasználó már bekapcsolta
-- a push-t (push_enabled=true), de a hozzájárulás bélyege hiányzik.

begin;

alter table public.notification_preferences
  add column if not exists push_enabled boolean not null default false,
  add column if not exists push_consent_at timestamptz,
  add column if not exists email_digest text not null default 'off',
  add column if not exists email_consent_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.stamp_notification_consent()
returns trigger
language plpgsql
as $$
begin
  if coalesce(new.email_digest, 'off') <> 'off' then
    if tg_op = 'INSERT' or coalesce(old.email_digest, 'off') = 'off'
       or new.email_consent_at is null then
      new.email_consent_at := now();
    end if;
  else
    new.email_consent_at := null;
  end if;

  if new.push_enabled then
    if tg_op = 'INSERT' or not coalesce(old.push_enabled, false)
       or new.push_consent_at is null then
      new.push_consent_at := now();
    end if;
  else
    new.push_consent_at := null;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists notification_preferences_consent_stamp
  on public.notification_preferences;
create trigger notification_preferences_consent_stamp
  before insert or update on public.notification_preferences
  for each row execute function public.stamp_notification_consent();

-- Már bekapcsolt, de bélyeg nélküli sorok pótlása (hozzájárulás a
-- bekapcsolással megtörtént, csak a bélyeg hiányzott).
update public.notification_preferences
set push_consent_at = now()
where push_enabled = true
  and push_consent_at is null;

commit;

notify pgrst, 'reload schema';

select
  (select count(*) from pg_trigger
    where tgname = 'notification_preferences_consent_stamp'
      and not tgisinternal) as consent_trigger,
  (select count(*) from public.notification_preferences
    where push_enabled = true and push_consent_at is null)
    as enabled_without_consent_must_be_0;
