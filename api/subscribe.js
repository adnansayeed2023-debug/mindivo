// POST /api/subscribe  {email, lang}  -> saves an email to the MINDIVO list (Neon Postgres).
const { neon } = require('@neondatabase/serverless');

let ready = null;
async function setup(sql) {
  await sql`create table if not exists mindivo_subscribers (
    id         bigint generated always as identity primary key,
    email      text not null unique,
    lang       text,
    created_at timestamptz not null default now()
  )`;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'POST only' }); }
  try {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const email = String((body && body.email) || '').trim().toLowerCase();
    const lang = (body && body.lang) === 'en' ? 'en' : 'bn';
    if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ error: 'invalid_email' });
    }
    const sql = neon(process.env.DATABASE_URL);
    ready = ready || setup(sql);
    await ready;
    const rows = await sql`insert into mindivo_subscribers (email, lang) values (${email}, ${lang})
                           on conflict (email) do nothing returning id`;
    res.status(200).json({ ok: true, already: rows.length === 0 });
  } catch (e) {
    ready = null;
    console.error('subscribe error', e);
    res.status(500).json({ error: 'database unavailable' });
  }
};
