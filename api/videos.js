// GET /api/videos — MINDIVO video list from the Neon Postgres database.
// On each cold start it creates the table if needed and syncs new or newly-live episodes from videos.json.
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
  await sql`alter table mindivo_videos add column if not exists title_en text`;
  await sql`alter table mindivo_videos add column if not exists series_en text`;
  // Add new episodes from videos.json, and turn "soon" rows live once videos.json has the video.
  // Rows you have edited in the database are otherwise left alone.
  for (const v of seed) {
    await sql`insert into mindivo_videos (episode, series, title, status, video_url, thumb_url, title_en, series_en)
              values (${v.episode}, ${v.series}, ${v.title}, ${v.status}, ${v.video_url}, ${v.thumb_url}, ${v.title_en || null}, ${v.series_en || null})
              on conflict (series, episode) do update
                set status = excluded.status, video_url = excluded.video_url, thumb_url = excluded.thumb_url
                where mindivo_videos.status = 'soon' and excluded.status = 'live'`;
    // Fill English titles that are still empty (never overwrites ones you've edited).
    await sql`update mindivo_videos set title_en = coalesce(title_en, ${v.title_en || null}),
                                        series_en = coalesce(series_en, ${v.series_en || null})
              where series = ${v.series} and episode = ${v.episode}`;
  }
}

module.exports = async (req, res) => {
  try {
    const sql = neon(process.env.DATABASE_URL);
    ready = ready || setup(sql);
    await ready;
    const rows = await sql`select episode, series, series_en, title, title_en, status, video_url, thumb_url
                           from mindivo_videos order by series, episode`;
    res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=15');
    res.status(200).json(rows);
  } catch (e) {
    ready = null;
    console.error('videos api error', e);
    res.status(500).json({ error: 'database unavailable' });
  }
};
