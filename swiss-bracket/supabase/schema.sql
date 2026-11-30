-- Swiss Bracket Future — Supabase setup. Run once in the Supabase SQL editor.

-- One row per stage; the whole bracket (teams, seeds, scores, settings) is a JSON document.
create table if not exists public.stages (
  id          text primary key,
  state       jsonb not null,
  updated_at  timestamptz not null default now()
);

-- Team library: names + logos saved for future stages.
create table if not exists public.teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  logo_url    text not null,
  created_at  timestamptz not null default now()
);

alter table public.stages enable row level security;
alter table public.teams  enable row level security;

-- Anyone can read (the public bracket page); only signed-in admins can write.
drop policy if exists "stages are public" on public.stages;
create policy "stages are public" on public.stages for select using (true);
drop policy if exists "admins write stages" on public.stages;
create policy "admins write stages" on public.stages for all to authenticated using (true) with check (true);

drop policy if exists "teams are public" on public.teams;
create policy "teams are public" on public.teams for select using (true);
drop policy if exists "admins write teams" on public.teams;
create policy "admins write teams" on public.teams for all to authenticated using (true) with check (true);

-- Live updates for the public page
alter publication supabase_realtime add table public.stages;

-- Public bucket for team logos
insert into storage.buckets (id, name, public) values ('logos', 'logos', true)
  on conflict (id) do nothing;
drop policy if exists "logos are public" on storage.objects;
create policy "logos are public" on storage.objects for select using (bucket_id = 'logos');
drop policy if exists "admins upload logos" on storage.objects;
create policy "admins upload logos" on storage.objects for insert to authenticated with check (bucket_id = 'logos');
