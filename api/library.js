// GET /api/library          -> list of readable books (for the library page)
// GET /api/library?b=slug   -> one book with all chapters
// Books are managed in /admin (Library tab). books/*.json only fills the table the first time.
const fs = require('fs');
const path = require('path');
const { sql } = require('./_db');

let ready = null;
function setup() {
  ready = ready || (async () => {
    await sql`create table if not exists mindivo_library (
      slug       text primary key,
      sort       int  not null default 100,
      status     text not null default 'live' check (status in ('live','hidden')),
      meta       jsonb not null,
      parts      jsonb not null default '[]',
      updated_at timestamptz not null default now()
    )`;
    const [{ n }] = await sql`select count(*)::int as n from mindivo_library`;
    if (n === 0) {
      const dir = path.join(__dirname, '..', 'books');
      let index = [];
      try { index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')); } catch {}
      let sort = 1;
      for (const it of index) {
        try {
          const b = JSON.parse(fs.readFileSync(path.join(dir, it.slug + '.json'), 'utf8'));
          const { parts, ...rest } = b;
          const meta = { ...rest, blurb: it.blurb, blurb_en: it.blurb_en };
          await sql`insert into mindivo_library (slug, sort, meta, parts) values (${it.slug}, ${sort++}, ${JSON.stringify(meta)}::jsonb, ${JSON.stringify(parts || [])}::jsonb)
                    on conflict (slug) do nothing`;
        } catch (e) { console.error('seed', it.slug, e.message); }
      }
    }
  })().catch(e => { ready = null; throw e; });
  return ready;
}

const handler = async (req, res) => {
  try {
    await setup();
    const slug = req.query.b ? String(req.query.b) : '';
    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=60');
    if (slug) {
      const r = (await sql`select slug, meta, parts from mindivo_library where slug = ${slug} and status = 'live'`)[0];
      if (!r) return res.status(404).json({ error: 'not_found' });
      return res.status(200).json({ ...r.meta, slug: r.slug, parts: r.parts });
    }
    const rows = await sql`select slug, meta, jsonb_array_length(parts)::int as chapters from mindivo_library where status = 'live' order by sort, slug`;
    return res.status(200).json(rows.map(r => ({ ...r.meta, slug: r.slug, chapters: r.chapters })));
  } catch (e) {
    console.error('library error', e);
    return res.status(500).json({ error: 'server' });
  }
};
module.exports = handler;
module.exports.setup = setup;
