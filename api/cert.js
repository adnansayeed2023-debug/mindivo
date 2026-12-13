// Certificate quizzes.
// GET  /api/cert?action=books        -> which books have a quiz (no questions)
// GET  /api/cert?id=MDV-XXXX-XXXX    -> verify a certificate (public)
// POST /api/cert {action:'start', slug, name}             -> new attempt: random questions, shuffled options, no answers
// POST /api/cert {action:'submit', attempt, answers:[...]} -> graded on the server; a pass (>= 80%) issues a certificate
const crypto = require('crypto');
const { sql, body } = require('./_db');
const QUIZ = require('./_quiz');

const MAX_TRIES = 3;            // attempts per book, per visitor, per 24 hours
const GRACE_SEC = 120;          // extra seconds allowed past the time limit (slow networks)

let ready = null;
function setup() {
  ready = ready || (async () => {
    await sql`create table if not exists mindivo_quiz_attempts (
      id         text primary key,
      slug       text not null,
      name       text not null,
      ip_hash    text not null,
      plan       jsonb not null,
      score      int,
      done       boolean not null default false,
      created_at timestamptz not null default now()
    )`;
    await sql`create index if not exists mindivo_quiz_attempts_ip on mindivo_quiz_attempts (ip_hash, slug, created_at)`;
    await sql`create table if not exists mindivo_certificates (
      id         text primary key,
      slug       text not null,
      name       text not null,
      score      int  not null,
      total      int  not null,
      revoked    boolean not null default false,
      created_at timestamptz not null default now()
    )`;
  })().catch(e => { ready = null; throw e; });
  return ready;
}

const rnd = n => crypto.randomInt(n);
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = () => 'MDV-' + Array.from({ length: 8 }, (_, i) => (i === 4 ? '-' : '') + ALPH[rnd(ALPH.length)]).join('');
function ipHash(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  return crypto.createHash('sha256').update('mindivo-quiz|' + (process.env.DATABASE_URL || '') + '|' + ip).digest('hex').slice(0, 32);
}
function cleanName(s) {
  s = String(s || '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f<>]/g, '').replace(/\s+/g, ' ').trim();
  return s.length >= 2 && s.length <= 60 ? s : '';
}
async function bookMeta(slug) {
  try {
    const r = (await sql`select meta from mindivo_library where slug = ${slug}`)[0];
    if (r) return r.meta;
  } catch {}
  return {};
}

async function certInfo(id) {
  const r = (await sql`select id, slug, name, score, total, revoked, to_char(created_at at time zone 'Asia/Dhaka','YYYY-MM-DD') as date from mindivo_certificates where id = ${id}`)[0];
  if (!r) return null;
  const m = await bookMeta(r.slug);
  return { ...r, kind: m.kind || 'full', title: m.title || r.slug, title_en: m.title_en || r.slug, author: m.author || '', author_en: m.author_en || '' };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await setup();
    if (req.method === 'GET') {
      if (req.query.action === 'books') {
        return res.status(200).json(Object.entries(QUIZ).map(([slug, q]) => ({ slug, count: q.count, pass: q.pass, minutes: q.minutes, tries: MAX_TRIES })));
      }
      const id = String(req.query.id || '').toUpperCase().trim();
      if (!/^MDV-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(id)) return res.status(400).json({ error: 'bad_id' });
      const c = await certInfo(id);
      if (!c) return res.status(404).json({ error: 'not_found' });
      return res.status(200).json(c);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const b = body(req);

    if (b.action === 'start') {
      const slug = String(b.slug || '');
      const quiz = Object.prototype.hasOwnProperty.call(QUIZ, slug) ? QUIZ[slug] : null;
      if (!quiz) return res.status(404).json({ error: 'no_quiz' });
      const name = cleanName(b.name);
      if (!name) return res.status(400).json({ error: 'name' });
      const ip = ipHash(req);
      const [{ n }] = await sql`select count(*)::int as n from mindivo_quiz_attempts where ip_hash = ${ip} and slug = ${slug} and created_at > now() - interval '24 hours'`;
      if (n >= MAX_TRIES) {
        const [{ next }] = await sql`select to_char((min(created_at) + interval '24 hours') at time zone 'Asia/Dhaka','YYYY-MM-DD HH24:MI') as next from mindivo_quiz_attempts where ip_hash = ${ip} and slug = ${slug} and created_at > now() - interval '24 hours'`;
        return res.status(429).json({ error: 'too_many', next });
      }
      const picks = shuffle(quiz.questions.map((_, i) => i)).slice(0, quiz.count);
      const plan = picks.map(qi => ({ q: qi, p: shuffle([0, 1, 2, 3]) }));   // p[k] = original option shown at position k
      const id = crypto.randomBytes(18).toString('base64url');
      await sql`insert into mindivo_quiz_attempts (id, slug, name, ip_hash, plan) values (${id}, ${slug}, ${name}, ${ip}, ${JSON.stringify(plan)}::jsonb)`;
      const questions = plan.map(({ q, p }) => ({ q: quiz.questions[q].q, o: p.map(k => quiz.questions[q].o[k]) }));
      return res.status(200).json({ attempt: id, minutes: quiz.minutes, pass: quiz.pass, total: quiz.count, tries_left: MAX_TRIES - n - 1, questions });
    }

    if (b.action === 'submit') {
      const id = String(b.attempt || '');
      const a = (await sql`select *, extract(epoch from now() - created_at)::int as age from mindivo_quiz_attempts where id = ${id}`)[0];
      if (!a) return res.status(404).json({ error: 'no_attempt' });
      if (a.done) return res.status(409).json({ error: 'done' });
      const quiz = QUIZ[a.slug];
      // mark done first so the same attempt cannot be graded twice
      const upd = await sql`update mindivo_quiz_attempts set done = true where id = ${id} and done = false returning id`;
      if (!upd.length) return res.status(409).json({ error: 'done' });
      const total = a.plan.length;
      if (a.age > quiz.minutes * 60 + GRACE_SEC) {
        await sql`update mindivo_quiz_attempts set score = 0 where id = ${id}`;
        return res.status(200).json({ passed: false, score: 0, total, needed: Math.ceil(total * quiz.pass), timeout: true });
      }
      const ans = Array.isArray(b.answers) ? b.answers : [];
      let score = 0;
      a.plan.forEach(({ q, p }, i) => {
        const pos = Number.isInteger(ans[i]) ? ans[i] : -1;
        if (pos >= 0 && pos < 4 && p[pos] === quiz.questions[q].a) score++;
      });
      await sql`update mindivo_quiz_attempts set score = ${score} where id = ${id}`;
      const needed = Math.ceil(total * quiz.pass);
      if (score < needed) return res.status(200).json({ passed: false, score, total, needed });
      let cid = code();
      for (let i = 0; i < 5; i++) {
        const r = await sql`insert into mindivo_certificates (id, slug, name, score, total) values (${cid}, ${a.slug}, ${a.name}, ${score}, ${total}) on conflict (id) do nothing returning id`;
        if (r.length) break;
        cid = code();
      }
      return res.status(200).json({ passed: true, score, total, needed, id: cid });
    }
    return res.status(400).json({ error: 'action' });
  } catch (e) {
    console.error('cert error', e);
    return res.status(500).json({ error: 'server' });
  }
};
module.exports.setup = setup;
