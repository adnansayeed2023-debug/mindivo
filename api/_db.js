// Shared helpers for the MINDIVO API: database, tables, admin sessions. (Files starting with _ are not routes.)
const { neon } = require('@neondatabase/serverless');
const crypto = require('crypto');

const sql = neon(process.env.DATABASE_URL);

const BOOK_SEED = [
  { slug: 'atomic-habits', status: 'live', sort: 1, bg: '#0E1A2B', fg: '#B8975A', title: 'অ্যাটমিক হ্যাবিটস', title_en: 'Atomic Habits', author: 'জেমস ক্লিয়ার', author_en: 'James Clear', topic: 'অভ্যাস', topic_en: 'Habits' },
  { slug: 'deep-work', status: 'next', sort: 2, bg: '#1f4a4f', fg: '#e8dcc2', title: 'ডিপ ওয়ার্ক', title_en: 'Deep Work', author: 'ক্যাল নিউপোর্ট', author_en: 'Cal Newport', topic: 'মনোযোগ', topic_en: 'Focus' },
  { slug: 'psychology-of-money', status: 'next', sort: 3, bg: '#6b5426', fg: '#f2ebdc', title: 'দ্য সাইকোলজি অব মানি', title_en: 'The Psychology of Money', author: 'মরগান হাউজেল', author_en: 'Morgan Housel', topic: 'টাকা ও সিদ্ধান্ত', topic_en: 'Money' },
  { slug: 'ikigai', status: 'next', sort: 4, bg: '#7a3b34', fg: '#f2ebdc', title: 'ইকিগাই', title_en: 'Ikigai', author: 'হেক্তর গার্সিয়া ও ফ্রান্সেস্ক মিরালেস', author_en: 'Héctor García & Francesc Miralles', topic: 'জীবনের উদ্দেশ্য', topic_en: 'Purpose' },
  { slug: 'mindset', status: 'next', sort: 5, bg: '#3e4a5f', fg: '#e8dcc2', title: 'মাইন্ডসেট', title_en: 'Mindset', author: 'ক্যারল ডুয়েক', author_en: 'Carol S. Dweck', topic: 'শেখার মানসিকতা', topic_en: 'Growth' },
];

let ready = null;
function setup() {
  ready = ready || (async () => {
    await sql`create table if not exists mindivo_admins (
      id         bigint generated always as identity primary key,
      email      text not null unique,
      pass_hash  text not null,
      created_at timestamptz not null default now()
    )`;
    await sql`create table if not exists mindivo_admin_sessions (
      token_hash text primary key,
      admin_id   bigint not null references mindivo_admins(id) on delete cascade,
      expires_at timestamptz not null
    )`;
    await sql`create table if not exists mindivo_books (
      id        bigint generated always as identity primary key,
      slug      text not null unique,
      status    text not null default 'next' check (status in ('live','next','hidden')),
      sort      int  not null default 100,
      bg        text not null default '#0E1A2B',
      fg        text not null default '#F2EBDC',
      title     text not null, title_en text,
      author    text, author_en text,
      topic     text, topic_en text
    )`;
    const [{ n }] = await sql`select count(*)::int as n from mindivo_books`;
    if (n === 0) {
      for (const b of BOOK_SEED) {
        await sql`insert into mindivo_books (slug, status, sort, bg, fg, title, title_en, author, author_en, topic, topic_en)
                  values (${b.slug}, ${b.status}, ${b.sort}, ${b.bg}, ${b.fg}, ${b.title}, ${b.title_en}, ${b.author}, ${b.author_en}, ${b.topic}, ${b.topic_en})
                  on conflict (slug) do nothing`;
      }
    }
    await sql`create table if not exists mindivo_votes (
      id bigint generated always as identity primary key, book text not null, created_at timestamptz not null default now())`;
    await sql`create table if not exists mindivo_subscribers (
      id bigint generated always as identity primary key, email text not null unique, lang text, created_at timestamptz not null default now())`;
  })().catch(e => { ready = null; throw e; });
  return ready;
}

const COOKIE = 'mindivo_admin';
const DAYS = 14;
const hash = t => crypto.createHash('sha256').update(t).digest('hex');

function readCookie(req) {
  const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([A-Za-z0-9_-]+)'));
  return m ? m[1] : null;
}
function setCookie(res, token, maxAge) {
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`);
}
async function startSession(res, adminId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await sql`insert into mindivo_admin_sessions (token_hash, admin_id, expires_at)
            values (${hash(token)}, ${adminId}, now() + make_interval(days => ${DAYS}))`;
  await sql`delete from mindivo_admin_sessions where expires_at < now()`;
  setCookie(res, token, DAYS * 86400);
}
async function currentAdmin(req) {
  const token = readCookie(req);
  if (!token) return null;
  const rows = await sql`select a.id, a.email from mindivo_admin_sessions s join mindivo_admins a on a.id = s.admin_id
                         where s.token_hash = ${hash(token)} and s.expires_at > now()`;
  return rows[0] || null;
}
async function endSession(req, res) {
  const token = readCookie(req);
  if (token) await sql`delete from mindivo_admin_sessions where token_hash = ${hash(token)}`;
  setCookie(res, '', 0);
}
function body(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  return b && typeof b === 'object' ? b : {};
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = { sql, setup, startSession, currentAdmin, endSession, body, safeEqual };
