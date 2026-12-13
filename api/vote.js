// GET  /api/vote            -> {counts: {book: n}}
// POST /api/vote {book}     -> records one vote for the next book (Neon Postgres).
const { neon } = require('@neondatabase/serverless');
const BOOKS = ['deep-work', 'psychology-of-money', 'ikigai', 'mindset'];

let ready = null;
async function setup(sql) {
  await sql`create table if not exists mindivo_votes (
    id         bigint generated always as identity primary key,
    book       text not null,
    created_at timestamptz not null default now()
  )`;
}

async function counts(sql) {
  const rows = await sql`select book, count(*)::int as n from mindivo_votes group by book`;
  const out = Object.fromEntries(BOOKS.map(b => [b, 0]));
  for (const r of rows) if (r.book in out) out[r.book] = r.n;
  return out;
}

module.exports = async (req, res) => {
  try {
    const sql = neon(process.env.DATABASE_URL);
    ready = ready || setup(sql);
    await ready;
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      const book = String((body && body.book) || '');
      if (!BOOKS.includes(book)) return res.status(400).json({ error: 'unknown_book' });
      await sql`insert into mindivo_votes (book) values (${book})`;
    } else if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'GET or POST' });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ counts: await counts(sql) });
  } catch (e) {
    ready = null;
    console.error('vote error', e);
    res.status(500).json({ error: 'database unavailable' });
  }
};
