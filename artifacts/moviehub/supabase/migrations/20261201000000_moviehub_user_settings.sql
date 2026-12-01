create table if not exists public.moviehub_user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint moviehub_user_settings_object check (jsonb_typeof(settings) = 'object')
);

alter table public.moviehub_user_settings enable row level security;

revoke all on table public.moviehub_user_settings from anon, authenticated;
grant select, insert, update on table public.moviehub_user_settings to authenticated;

drop policy if exists "Users can read their own Moviehub settings" on public.moviehub_user_settings;
create policy "Users can read their own Moviehub settings"
  on public.moviehub_user_settings
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own Moviehub settings" on public.moviehub_user_settings;
create policy "Users can create their own Moviehub settings"
  on public.moviehub_user_settings
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own Moviehub settings" on public.moviehub_user_settings;
create policy "Users can update their own Moviehub settings"
  on public.moviehub_user_settings
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
