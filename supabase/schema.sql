create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'name', ''))
  on conflict (id) do update
    set email = excluded.email,
        display_name = coalesce(excluded.display_name, public.profiles.display_name);
  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

drop trigger if exists cyberpal_auth_user_created on auth.users;
create trigger cyberpal_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

drop trigger if exists cyberpal_auth_user_email_updated on auth.users;
create trigger cyberpal_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_new_auth_user();

insert into public.profiles (id, email, display_name)
select users.id, users.email, nullif(users.raw_user_meta_data ->> 'name', '')
from auth.users as users
where users.email is not null
on conflict (id) do update
  set email = excluded.email,
      display_name = coalesce(excluded.display_name, public.profiles.display_name);

create or replace function public.is_cyberpal_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_cyberpal_admin() from public, anon;
grant execute on function public.is_cyberpal_admin() to authenticated;

drop policy if exists "Users can read their profile and admins can read all profiles" on public.profiles;
create policy "Users can read their profile and admins can read all profiles"
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()) or public.is_cyberpal_admin());

create or replace function public.promote_initial_admin()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_email text;
  email_confirmed_at timestamptz;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Sign in before requesting administrator access.'
      using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('cyberpal-initial-admin'));

  select users.email, users.email_confirmed_at
    into current_email, email_confirmed_at
    from auth.users as users
    where users.id = current_user_id;

  if pg_catalog.lower(coalesce(current_email, '')) <> 'medoabdelzaher88@gmail.com'
     or email_confirmed_at is null then
    raise exception 'This verified account is not authorized for initial administrator access.'
      using errcode = '42501';
  end if;

  if exists (select 1 from public.profiles where role = 'admin') then
    return false;
  end if;

  update public.profiles
    set role = 'admin'
    where id = current_user_id;

  return found;
end;
$$;

revoke all on function public.promote_initial_admin() from public, anon;
grant execute on function public.promote_initial_admin() to authenticated;
