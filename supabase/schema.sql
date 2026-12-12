-- MINDIVO backend: video list read by the website every 20 seconds.
create table if not exists public.videos (
  id          bigint generated always as identity primary key,
  episode     int  not null,
  series      text not null default 'অ্যাটমিক হ্যাবিটস',
  title       text not null,
  status      text not null default 'live' check (status in ('live','soon')),
  video_url   text,
  thumb_url   text,
  created_at  timestamptz not null default now(),
  unique (series, episode)
);

alter table public.videos enable row level security;

-- Anyone may read; only you (from the Supabase dashboard) can add or change rows.
create policy "public can read videos" on public.videos
  for select to anon, authenticated using (true);
