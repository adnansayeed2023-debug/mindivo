// GET /api/videos — MINDIVO video list from the Neon Postgres database (managed in /admin).
// videos.json is only used to fill the table the very first time; after that the admin dashboard is the source.
const { sql } = require('./_db');
const seed = require('../videos.json');

let ready = null;
function setup() {
  ready = ready || (async () => {
    await sql`create table if not exists mindivo_videos (
      id          bigint generated always as identity primary key,
      episode     int  not null,
      series      text not null default 'অ্যাটমিক হ্যাবিটস',
      title       text not null,
      status      text not null default 'live',
      video_url   text,
      thumb_url   text,
      created_at  timestamptz not null default now(),
      unique (series, episode)
    )`;
    await sql`alter table mindivo_videos add column if not exists title_en text`;
    await sql`alter table mindivo_videos add column if not exists series_en text`;
    await sql`alter table mindivo_videos drop constraint if exists mindivo_videos_status_check`;
    await sql`alter table mindivo_videos add constraint mindivo_videos_status_check check (status in ('live','soon','hidden'))`;
    const [{ n }] = await sql`select count(*)::int as n from mindivo_videos`;
    if (n === 0) {
      for (const v of seed) {
        await sql`insert into mindivo_videos (episode, series, title, status, video_url, thumb_url, title_en, series_en)
                  values (${v.episode}, ${v.series}, ${v.title}, ${v.status}, ${v.video_url}, ${v.thumb_url}, ${v.title_en || null}, ${v.series_en || null})
                  on conflict (series, episode) do nothing`;
      }
    }
  })().catch(e => { ready = null; throw e; });
  return ready;
}

module.exports = async (req, res) => {
  try {
    await setup();
    const rows = await sql`select episode, series, series_en, title, title_en, status, video_url, thumb_url
                           from mindivo_videos where status <> 'hidden' order by series, episode`;
    res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=15');
    res.status(200).json(rows);
  } catch (e) {
    console.error('videos api error', e);
    res.status(500).json({ error: 'database unavailable' });
  }
};
module.exports.setup = setup;
