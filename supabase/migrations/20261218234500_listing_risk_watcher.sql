-- PiacPro automatikus kamu-/csalásfigyelő (szerveroldali kikényszerítés)
-- Gyanús szavak, külső link, telefon/e-mail a szövegben, túl alacsony ár,
-- ismétlés, túl gyors feladás, új fiók korlát.
-- Magas kockázat: moderation_status='pending' (nem nyilvános), jelzés az
-- admin/moderátor sorba (listing_risk_flags). Automatikus törlés/tiltás nincs.
-- Adatot nem töröl. Jóváhagyással futtatandó egy tranzakcióban.

begin;

create table if not exists public.listing_risk_flags (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  score integer not null check (score between 0 and 100),
  level text not null check (level in ('watch', 'hold')),
  reasons jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'reviewed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id)
);
create index if not exists listing_risk_flags_status_created_idx
  on public.listing_risk_flags(status, created_at desc);
create index if not exists listing_risk_flags_listing_idx
  on public.listing_risk_flags(listing_id);

alter table public.listing_risk_flags enable row level security;
revoke all on public.listing_risk_flags from public, anon;
grant select, update on public.listing_risk_flags to authenticated;

drop policy if exists piacpro_risk_flags_moderator_select on public.listing_risk_flags;
create policy piacpro_risk_flags_moderator_select
  on public.listing_risk_flags for select to authenticated
  using (public.is_moderator());
drop policy if exists piacpro_risk_flags_moderator_update on public.listing_risk_flags;
create policy piacpro_risk_flags_moderator_update
  on public.listing_risk_flags for update to authenticated
  using (public.is_moderator()) with check (public.is_moderator());

create or replace function public.piacpro_normalize_risk_text(p_text text)
returns text language sql immutable set search_path = public as $$
  select regexp_replace(
    translate(lower(coalesce(p_text, '')),
      'áéíóöőúüűàèìòùäëïöüÿçñ',
      'aeiooouuuuaeiouaeiouycn'),
    '[^a-z0-9]+', ' ', 'g');
$$;

create or replace function public.piacpro_listing_risk(
  p_listing_id uuid, p_seller_id uuid, p_title text, p_description text,
  p_price numeric, p_listing_type text
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_raw text := coalesce(p_title, '') || ' ' || coalesce(p_description, '');
  v_norm text := public.piacpro_normalize_risk_text(v_raw);
  v_score integer := 0;
  v_reasons jsonb := '[]'::jsonb;
  v_created timestamptz;
  v_verified boolean := false;
  v_sales integer := 0;
  v_reviews integer := 0;
  v_age_days integer;
  v_new_account boolean := false;
  v_trusted boolean := false;
  v_dup integer := 0;
  v_hour integer := 0;
  v_day integer := 0;
begin
  select created_at, coalesce(verified, false), coalesce(total_sales, 0), coalesce(total_reviews, 0)
    into v_created, v_verified, v_sales, v_reviews
    from public.profiles where id = p_seller_id;
  v_age_days := case when v_created is null then null
    else greatest(0, floor(extract(epoch from (now() - v_created)) / 86400)::integer) end;
  v_new_account := v_age_days is not null and v_age_days < 7;
  v_trusted := v_verified or v_sales >= 5 or v_reviews >= 5;

  if v_norm ~ '(elore utal|elore fiz|elore penz|utalj elore|fizess elore|csak atutalas)' then
    v_score := v_score + 35; v_reasons := v_reasons || '["Előre utalást / előre fizetést kér"]'::jsonb; end if;
  if v_norm ~ '(crypto only|bitcoin|kriptovaluta|ajandekkartya|gift card|western union|moneygram)' then
    v_score := v_score + 35; v_reasons := v_reasons || '["Kripto / ajándékkártyás fizetést kér"]'::jsonb; end if;
  if v_norm ~ '(whatsapp|telegram|viber|messengeren irj)' then
    v_score := v_score + 25; v_reasons := v_reasons || '["PiacPrón kívüli kapcsolattartásra terel"]'::jsonb; end if;
  if v_norm ~ '(nem talalkozom|szemelyes atvetel nincs|csak postan)' then
    v_score := v_score + 20; v_reasons := v_reasons || '["Személyes átvételt kizár"]'::jsonb; end if;
  if v_norm ~ '(100 biztos|garantalt nyeremeny|nyeremeny|orokseg|ingyen penz)' then
    v_score := v_score + 25; v_reasons := v_reasons || '["Túl szép ígéret / nyeremény jellegű szöveg"]'::jsonb; end if;
  if lower(v_raw) ~ '(https?://|www\.|bit\.ly|tinyurl|t\.me|wa\.me)'
     or (lower(v_raw) ~ '[a-z0-9-]+\.(hu|com|net|org|io|xyz|top|shop|online|site|info)'
         and lower(v_raw) !~ 'piacpro\.hu') then
    v_score := v_score + 30; v_reasons := v_reasons || '["Külső link a hirdetés szövegében"]'::jsonb; end if;
  if regexp_replace(v_raw, '[^0-9+]', ' ', 'g') ~ '(\+36|0036|06) *(20|30|31|50|70) *[0-9]{3} *[0-9]{4}' then
    v_score := v_score + 15; v_reasons := v_reasons || '["Telefonszám a címben/leírásban"]'::jsonb; end if;
  if v_raw ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
    v_score := v_score + 15; v_reasons := v_reasons || '["E-mail cím a címben/leírásban"]'::jsonb; end if;

  if coalesce(p_listing_type, 'regular') = 'regular' and p_price is not null then
    if p_price > 0 and p_price < 100 then
      v_score := v_score + 25; v_reasons := v_reasons || '["Jelképes, túl alacsony ár (100 Ft alatt)"]'::jsonb; end if;
    if ((v_norm ~ '(iphone|ipad|macbook|playstation|ps5|ps4|xbox|nintendo|rtx|geforce|arany|rolex)' and p_price > 0 and p_price < 20000)
        or (v_norm ~ '(szemelyauto|robogo|quad)' and p_price > 0 and p_price < 50000)) then
      v_score := v_score + 30; v_reasons := v_reasons || '["Gyanúsan alacsony ár értékes tárgy esetén"]'::jsonb; end if;
  end if;

  if v_age_days is not null and v_age_days < 1 and not v_trusted then
    v_score := v_score + 20; v_reasons := v_reasons || '["Kevesebb mint 1 napos fiók"]'::jsonb;
  elsif v_new_account and not v_trusted then
    v_score := v_score + 10; v_reasons := v_reasons || '["Kevesebb mint 7 napos fiók"]'::jsonb; end if;

  select count(*) into v_dup from public.listings l
   where l.seller_id = p_seller_id and l.status <> 'deleted'
     and (p_listing_id is null or l.id <> p_listing_id)
     and l.created_at > now() - interval '7 days'
     and public.piacpro_normalize_risk_text(l.title) = public.piacpro_normalize_risk_text(p_title);
  if v_dup > 0 then
    v_score := v_score + 35; v_reasons := v_reasons || '["Ugyanilyen hirdetés már fel van adva (ismétlés)"]'::jsonb; end if;

  select count(*) filter (where created_at > now() - interval '1 hour'),
         count(*) filter (where created_at > now() - interval '1 day')
    into v_hour, v_day
    from public.listings
   where seller_id = p_seller_id and status <> 'deleted'
     and (p_listing_id is null or id <> p_listing_id);
  if v_hour >= 5 then
    v_score := v_score + 30; v_reasons := v_reasons || '["Túl sok hirdetés rövid idő alatt"]'::jsonb; end if;
  if v_day >= 20 then
    v_score := v_score + 30; v_reasons := v_reasons || '["Túl sok hirdetés egy nap alatt"]'::jsonb; end if;
  if v_new_account and v_day >= 3 then
    v_score := v_score + 40; v_reasons := v_reasons || '["Új fiók napi korlátja elérve (3 hirdetés/nap az első héten)"]'::jsonb; end if;

  if v_trusted then v_score := greatest(0, v_score - 15); end if;
  v_score := least(100, v_score);
  return jsonb_build_object(
    'score', v_score,
    'hold', v_score >= case when v_new_account and not v_trusted then 40 else 60 end,
    'reasons', v_reasons);
end;
$$;

create or replace function public.piacpro_listing_risk_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_risk jsonb;
begin
  -- Moderátor/admin/tulajdonos elbírálása nem tartódik vissza, és a
  -- feladó saját pending hirdetését nem hagyhatja jóvá maga.
  if auth.uid() is not null and public.is_moderator() then
    return new;
  end if;
  if tg_op = 'UPDATE' and coalesce(old.moderation_status, 'active') = 'pending'
     and coalesce(new.moderation_status, 'active') = 'active'
     and auth.uid() = old.seller_id then
    new.moderation_status := 'pending';
  end if;
  select coalesce(role, case when coalesce(is_super_admin, false) then 'owner'
                             when coalesce(is_admin, false) then 'admin' else 'user' end)
    into v_role from public.profiles where id = new.seller_id;
  if v_role in ('owner', 'admin', 'moderator') then
    return new;
  end if;
  if coalesce(new.status, 'active') = 'deleted' then
    return new;
  end if;
  v_risk := public.piacpro_listing_risk(new.id, new.seller_id, new.title, new.description, new.price, new.listing_type);
  if coalesce((v_risk ->> 'hold')::boolean, false) then
    new.moderation_status := 'pending';
  end if;
  return new;
end;
$$;

create or replace function public.piacpro_listing_risk_flag()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_risk jsonb;
  v_score integer;
begin
  if tg_op = 'UPDATE' and auth.uid() is not null and public.is_moderator()
     and coalesce(new.moderation_status, 'active') in ('active', 'rejected', 'hidden') then
    update public.listing_risk_flags
       set status = 'reviewed', reviewed_at = now(), reviewed_by = auth.uid()
     where listing_id = new.id and status = 'pending';
    return new;
  end if;
  select coalesce(role, case when coalesce(is_super_admin, false) then 'owner'
                             when coalesce(is_admin, false) then 'admin' else 'user' end)
    into v_role from public.profiles where id = new.seller_id;
  if v_role in ('owner', 'admin', 'moderator') or coalesce(new.status, 'active') = 'deleted' then
    return new;
  end if;
  v_risk := public.piacpro_listing_risk(new.id, new.seller_id, new.title, new.description, new.price, new.listing_type);
  v_score := coalesce((v_risk ->> 'score')::integer, 0);
  if v_score >= 30 and not exists (
    select 1 from public.listing_risk_flags
     where listing_id = new.id and status = 'pending' and score = v_score
       and created_at > now() - interval '1 day'
  ) then
    insert into public.listing_risk_flags (listing_id, seller_id, score, level, reasons)
    values (new.id, new.seller_id, v_score,
            case when coalesce((v_risk ->> 'hold')::boolean, false) then 'hold' else 'watch' end,
            coalesce(v_risk -> 'reasons', '[]'::jsonb));
  end if;
  return new;
end;
$$;

drop trigger if exists piacpro_listing_risk_guard_trg on public.listings;
create trigger piacpro_listing_risk_guard_trg
  before insert or update of title, description, price, listing_type, status, moderation_status
  on public.listings for each row execute function public.piacpro_listing_risk_guard();

drop trigger if exists piacpro_listing_risk_flag_trg on public.listings;
create trigger piacpro_listing_risk_flag_trg
  after insert or update of title, description, price, listing_type, status, moderation_status
  on public.listings for each row execute function public.piacpro_listing_risk_flag();

revoke execute on function public.piacpro_normalize_risk_text(text) from public, anon, authenticated;
revoke execute on function public.piacpro_listing_risk(uuid, uuid, text, text, numeric, text) from public, anon, authenticated;
revoke execute on function public.piacpro_listing_risk_guard() from public, anon, authenticated;
revoke execute on function public.piacpro_listing_risk_flag() from public, anon, authenticated;

commit;

-- Ellenőrzés (rollback tesztben): új fiók + előre utalás + link + alacsony ár
-- => moderation_status='pending' és pending listing_risk_flags sor;
-- moderátor jóváhagyás után flag reviewed; feladó önjóváhagyása pending marad.
