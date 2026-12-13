// GET  /api/books           -> {books:[...], counts:{slug:n}}   (bookshelf, managed in /admin)
// POST /api/books {book}    -> one vote for a book whose status is 'next'
const { sql, setup, body } = require('./_db');

async function payload() {
  const books = await sql`select slug, status, sort, bg, fg, title, title_en, author, author_en, topic, topic_en
                          from mindivo_books where status <> 'hidden' order by sort, id`;
  const rows = await sql`select book, count(*)::int as n from mindivo_votes group by book`;
  const counts = {};
  for (const b of books) if (b.status === 'next') counts[b.slug] = 0;
  for (const r of rows) if (r.book in counts) counts[r.book] = r.n;
  return { books, counts };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await setup();
    if (req.method === 'POST') {
      const slug = String(body(req).book || '');
      const ok = await sql`select 1 from mindivo_books where slug = ${slug} and status = 'next'`;
      if (!ok.length) return res.status(400).json({ error: 'unknown_book' });
      await sql`insert into mindivo_votes (book) values (${slug})`;
    } else if (req.method !== 'GET') {
      return res.status(405).json({ error: 'method' });
    }
    return res.status(200).json(await payload());
  } catch (e) {
    console.error('books error', e);
    return res.status(500).json({ error: 'server' });
  }
};
