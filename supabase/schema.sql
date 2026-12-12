-- MINDIVO backend: video list read by the website every 20 seconds.
create table if not exists public.mindivo_videos (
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

alter table public.mindivo_videos enable row level security;

-- Anyone may read; only you (from the Supabase dashboard) can add or change rows.
create policy "public can read mindivo videos" on public.mindivo_videos
  for select to anon, authenticated using (true);

insert into public.mindivo_videos (episode, series, title, status, video_url, thumb_url) values
  (1, 'অ্যাটমিক হ্যাবিটস', 'ইচ্ছাশক্তি
নাকি পথ?', 'live', 'v/short-01.mp4', 'img/short-01.jpg'),
  (2, 'অ্যাটমিক হ্যাবিটস', 'অ্যাটমিক হ্যাবিটস
বইটা কী নিয়ে?', 'live', 'v/short-02.mp4', 'img/short-02.jpg'),
  (3, 'অ্যাটমিক হ্যাবিটস', 'প্রতিদিন ১%
এক বছরে ৩৭ গুণ', 'live', 'v/short-03.mp4', 'img/short-03.jpg'),
  (4, 'অ্যাটমিক হ্যাবিটস', 'লক্ষ্য নয়,
সিস্টেম', 'live', 'v/short-04.mp4', 'img/short-04.jpg'),
  (5, 'অ্যাটমিক হ্যাবিটস', 'প্রতিটি অভ্যাসের
৪টি ধাপ', 'soon', null, null),
  (6, 'অ্যাটমিক হ্যাবিটস', 'অভ্যাসকে
আকর্ষণীয় করুন', 'live', 'v/short-06.mp4', 'img/short-06.jpg'),
  (7, 'অ্যাটমিক হ্যাবিটস', 'দুই মিনিটের
নিয়ম', 'live', 'v/short-07.mp4', 'img/short-07.jpg'),
  (8, 'অ্যাটমিক হ্যাবিটস', 'পরপর দুবার
নয়', 'live', 'v/short-08.mp4', 'img/short-08.jpg'),
  (9, 'অ্যাটমিক হ্যাবিটস', 'বইটির
দুর্বলতা কোথায়?', 'live', 'v/short-09.mp4', 'img/short-09.jpg'),
  (10, 'অ্যাটমিক হ্যাবিটস', 'বইটা কি
আপনার জন্য?', 'live', 'v/short-10.mp4', 'img/short-10.jpg')
on conflict (series, episode) do nothing;
