-- Run this once in Supabase: SQL Editor → New query → paste → Run.
-- It creates one private row per signed-in person to hold their $200K board.

create table if not exists public.boards (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.boards enable row level security;

-- Each person can only see and change their own row.
create policy "read own board"   on public.boards for select using (auth.uid() = user_id);
create policy "add own board"    on public.boards for insert with check (auth.uid() = user_id);
create policy "update own board" on public.boards for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
