// GET /api/videos — MINDIVO video list from the Neon Postgres database.
// On first run it creates the table and fills it from videos.json.
const { neon } = require('@neondatabase/serverless');
const seed = require('../videos.json');

let ready = null;
async function setup(sql) {
  await sql`create table if not exists mindivo_videos (
    id          bigint generated always as identity primary key,
    episode     int  not null,
    series      text not null default 'অ্যাটমিক হ্যাবিটস',
    title       text not null,
    status      text not null default 'live' check (status in ('live','soon')),
    video_url   text,
    thumb_url   text,
    created_at  timestamptz not null default now(),
    unique (series, episode)
  )`;
  const [{ n }] = await sql`select count(*)::int as n from mindivo_videos`;
  if (n === 0) {
    for (const v of seed) {
      await sql`insert into mindivo_videos (episode, series, title, status, video_url, thumb_url)
                values (${v.episode}, ${v.series}, ${v.title}, ${v.status}, ${v.video_url}, ${v.thumb_url})
                on conflict (series, episode) do nothing`;
    }
  }
}

module.exports = async (req, res) => {
  try {
    const sql = neon(process.env.DATABASE_URL);
    ready = ready || setup(sql);
    await ready;
    const rows = await sql`select episode, series, title, status, video_url, thumb_url
                           from mindivo_videos order by series, episode`;
    res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=15');
    res.status(200).json(rows);
  } catch (e) {
    ready = null;
    console.error('videos api error', e);
    res.status(500).json({ error: 'database unavailable' });
  }
};
