-- PartShelf shared stock. Run once in Supabase: SQL Editor > New query > paste > change the two values below > Run.
-- Running it again is safe: it keeps your data.
begin;

create table if not exists public.ps_people (
  email text primary key check (email = lower(btrim(email)) and email like '%_@_%'),
  name text not null check (btrim(name) <> ''),
  role text not null default 'staff' check (role in ('admin', 'staff'))
);

do $$
declare
  owner_email text := 'CHANGE-ME';   -- <<< your sign-in email
  owner_name  text := 'CHANGE-ME';   -- <<< your name, as it should appear in the history
begin
  if exists (select 1 from public.ps_people where role = 'admin') then return; end if;
  if owner_email = 'CHANGE-ME' or owner_name = 'CHANGE-ME' then
    raise exception 'Change owner_email and owner_name near the top of this script, then run it again.';
  end if;
  insert into public.ps_people values (lower(btrim(owner_email)), btrim(owner_name), 'admin');
end $$;

-- rev goes up by one with every saved change. Devices use it to ask for only what is new.
create table if not exists public.ps_meta (id boolean primary key default true check (id), rev bigint not null default 0);
insert into public.ps_meta default values on conflict do nothing;

create table if not exists public.ps_parts (id text primary key, rev bigint not null, data jsonb not null);
create unique index if not exists ps_parts_sku on public.ps_parts (lower(data->>'sku'));
create unique index if not exists ps_parts_barcode on public.ps_parts (lower(data->>'barcode')) where data->>'barcode' <> '';
create index if not exists ps_parts_rev on public.ps_parts (rev);

create table if not exists public.ps_locations (id text primary key, rev bigint not null, data jsonb not null);
create unique index if not exists ps_locations_code on public.ps_locations (lower(data->>'site'), lower(data->>'code'));
create index if not exists ps_locations_rev on public.ps_locations (rev);

create table if not exists public.ps_txns (
  id text primary key, seq bigint generated always as identity unique, rev bigint not null, data jsonb not null
);
create unique index if not exists ps_txns_undo_once on public.ps_txns ((data->>'undoes')) where data->>'undoes' is not null;
create index if not exists ps_txns_rev on public.ps_txns (rev);

-- The check on qty is the final guard: no shelf can go below zero, whatever a device sends.
create table if not exists public.ps_stock (
  part text not null references public.ps_parts, loc text not null references public.ps_locations,
  qty numeric not null default 0 check (qty >= 0), primary key (part, loc)
);

-- Nobody can touch the tables directly. Everything goes through the functions below.
alter table public.ps_people enable row level security;
alter table public.ps_meta enable row level security;
alter table public.ps_parts enable row level security;
alter table public.ps_locations enable row level security;
alter table public.ps_txns enable row level security;
alter table public.ps_stock enable row level security;
revoke all on public.ps_people, public.ps_meta, public.ps_parts, public.ps_locations, public.ps_txns, public.ps_stock from public, anon, authenticated;

create or replace function public.ps_me() returns public.ps_people
language plpgsql stable security definer set search_path = '' as $$
declare me public.ps_people;
begin
  select p.* into me from public.ps_people p join auth.users u on lower(u.email) = p.email
    where u.id = auth.uid() and u.email_confirmed_at is not null;
  if me.email is null then raise exception 'This account does not have access. Ask an admin to add it.' using errcode = '42501'; end if;
  return me;
end $$;

create or replace function public.ps_changes(since bigint, me public.ps_people) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rev', (select rev from public.ps_meta), 'me', to_jsonb(me),
    'parts', coalesce((select jsonb_agg(data) from public.ps_parts where rev > since), '[]'),
    'locations', coalesce((select jsonb_agg(data) from public.ps_locations where rev > since), '[]'),
    'txns', coalesce((select jsonb_agg(data order by seq) from public.ps_txns where rev > since), '[]'))
$$;

create or replace function public.ps_pull(since bigint) returns jsonb
language sql stable security definer set search_path = '' as $$ select public.ps_changes(since, public.ps_me()) $$;

-- Save a change that was worked out from revision `base`. If someone saved first, nothing is written
-- and the newer data comes back with conflict = true, so the device can check again and retry.
create or replace function public.ps_apply(base bigint, changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.ps_people := public.ps_me(); cur bigint; nxt bigint; t jsonb;
begin
  select rev into cur from public.ps_meta for update;
  if cur is distinct from base then return public.ps_changes(base, me) || '{"conflict": true}'; end if;
  nxt := cur + 1;

  insert into public.ps_parts (id, rev, data) select x->>'id', nxt, x from jsonb_array_elements(changes->'parts') x
    on conflict (id) do update set rev = excluded.rev, data = excluded.data;
  insert into public.ps_locations (id, rev, data) select x->>'id', nxt, x from jsonb_array_elements(changes->'locations') x
    on conflict (id) do update set rev = excluded.rev, data = excluded.data;

  for t in select x from jsonb_array_elements(changes->'txns') with ordinality e(x, n) order by n loop
    if coalesce(t->>'type', '') not in ('receive', 'return', 'sale', 'job', 'scrap', 'move', 'count', 'undo')
      or coalesce(jsonb_array_length(t->'lines'), 0) = 0
      or exists (select 1 from jsonb_array_elements(t->'lines') l
        where coalesce((l->>'qty')::numeric, 0) <= 0 or l->>'part' is null or coalesce(l->>'from', l->>'to') is null)
    then raise exception 'That stock change is not valid.'; end if;
    -- Who and when come from the server. Only the very first upload keeps its old history.
    if cur > 0 then t := t || jsonb_build_object('by', me.name, 'user', me.email, 'ts', floor(extract(epoch from clock_timestamp()) * 1000)); end if;
    insert into public.ps_txns (id, rev, data) values (t->>'id', nxt, t);
  end loop;

  create temp table if not exists ps_delta (part text, loc text, qty numeric) on commit drop;
  truncate pg_temp.ps_delta;
  insert into pg_temp.ps_delta
    select part, loc, sum(q) from (
      select l->>'part' part, s.loc, s.sign * (l->>'qty')::numeric q
      from jsonb_array_elements(changes->'txns') x, jsonb_array_elements(x->'lines') l,
        lateral (values (l->>'from', -1), (l->>'to', 1)) s(loc, sign) where s.loc is not null) d
    group by part, loc;
  insert into public.ps_stock (part, loc) select part, loc from pg_temp.ps_delta on conflict do nothing;
  update public.ps_stock s set qty = s.qty + d.qty from pg_temp.ps_delta d where s.part = d.part and s.loc = d.loc;

  if exists (select 1 from public.ps_stock s join public.ps_parts p on p.id = s.part join public.ps_locations l on l.id = s.loc
    where s.qty > 0 and (p.data->>'archived' = 'true' or l.data->>'archived' = 'true'))
  then raise exception 'An archived part or shelf cannot hold stock.'; end if;

  update public.ps_meta set rev = nxt;
  return public.ps_changes(base, me);
exception
  when check_violation then raise exception 'There is not enough stock on that shelf.';
  when unique_violation then raise exception 'That already exists.';
end $$;

create or replace function public.ps_list_people() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (public.ps_me()).role <> 'admin' then raise exception 'Only an admin can do that.'; end if;
  return (select jsonb_agg(to_jsonb(p) || jsonb_build_object('login', exists (select 1 from auth.users u where lower(u.email) = p.email and u.email_confirmed_at is not null)) order by p.name) from public.ps_people p);
end $$;

create or replace function public.ps_save_person(email text, name text, role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if (public.ps_me()).role <> 'admin' then raise exception 'Only an admin can do that.'; end if;
  perform 1 from public.ps_meta for update;
  insert into public.ps_people values (lower(btrim($1)), btrim($2), $3)
    on conflict on constraint ps_people_pkey do update set name = excluded.name, role = excluded.role;
  if not exists (select 1 from public.ps_people p where p.role = 'admin') then raise exception 'There must be at least one admin.'; end if;
  return public.ps_list_people();
exception when check_violation then raise exception 'Enter a full email address and a name.';
end $$;

create or replace function public.ps_remove_person(email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if (public.ps_me()).role <> 'admin' then raise exception 'Only an admin can do that.'; end if;
  if (public.ps_me()).email = lower(btrim($1)) then raise exception 'You cannot remove yourself. Ask another admin.'; end if;
  perform 1 from public.ps_meta for update;
  delete from public.ps_people p where p.email = lower(btrim($1));
  if not exists (select 1 from public.ps_people p where p.role = 'admin') then raise exception 'There must be at least one admin.'; end if;
  return public.ps_list_people();
end $$;

revoke execute on function public.ps_me(), public.ps_changes(bigint, public.ps_people), public.ps_pull(bigint), public.ps_apply(bigint, jsonb),
  public.ps_list_people(), public.ps_save_person(text, text, text), public.ps_remove_person(text) from public, anon, authenticated;
grant execute on function public.ps_pull(bigint), public.ps_apply(bigint, jsonb),
  public.ps_list_people(), public.ps_save_person(text, text, text), public.ps_remove_person(text) to authenticated;

commit;
notify pgrst, 'reload schema';
