// /api/admin — everything the MINDIVO admin dashboard does. All actions except setup/login need an admin session.
// GET  ?action=me
// POST {action, ...}
const bcrypt = require('bcryptjs');
const { sql, setup, startSession, currentAdmin, endSession, body, safeEqual } = require('./_db');
const videos = require('./videos');
const popup = require('./popup');
const library = require('./library');
const site = require('./site');
const cert = require('./cert');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const str = (v, max = 500) => { const s = String(v ?? '').trim().slice(0, max); return s || null; };
const url = v => { const s = str(v, 1000); if (!s) return null; if (/^(https:\/\/|v\/|img\/)/.test(s)) return s; throw Object.assign(new Error('bad_url'), { code: 400 }); };
const color = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? v : d);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };

async function tooManyFails(email) {
  await sql`create table if not exists mindivo_admin_fails (email text not null, at timestamptz not null default now())`;
  await sql`delete from mindivo_admin_fails where at < now() - interval '1 day'`;
  const [{ n }] = await sql`select count(*)::int as n from mindivo_admin_fails where email = ${email} and at > now() - interval '15 minutes'`;
  return n >= 8;
}

const A = {
  // ---------- account ----------
  async setup(b, req, res) {
    const code = process.env.ADMIN_SETUP_CODE || '';
    const [{ n }] = await sql`select count(*)::int as n from mindivo_admins`;
    if (n > 0) return [409, { error: 'admin_exists' }];
    if (!code || !safeEqual(String(b.code || ''), code)) return [403, { error: 'bad_code' }];
    const email = String(b.email || '').trim().toLowerCase();
    if (!EMAIL.test(email)) return [400, { error: 'bad_email' }];
    if (String(b.password || '').length < 10) return [400, { error: 'short_password' }];
    const pass = await bcrypt.hash(String(b.password), 11);
    const [a] = await sql`insert into mindivo_admins (email, pass_hash) values (${email}, ${pass}) returning id`;
    await startSession(res, a.id);
    return [200, { ok: true, email }];
  },
  async login(b, req, res) {
    const email = String(b.email || '').trim().toLowerCase();
    if (await tooManyFails(email)) return [429, { error: 'too_many' }];
    const a = (await sql`select id, pass_hash from mindivo_admins where email = ${email}`)[0];
    const ok = a && await bcrypt.compare(String(b.password || ''), a.pass_hash);
    if (!ok) { await sql`insert into mindivo_admin_fails (email) values (${email})`; return [401, { error: 'wrong' }]; }
    await startSession(res, a.id);
    return [200, { ok: true, email }];
  },
  async logout(b, req, res) { await endSession(req, res); return [200, { ok: true }]; },
  async password(b, req, res, admin) {
    if (String(b.password || '').length < 10) return [400, { error: 'short_password' }];
    const pass = await bcrypt.hash(String(b.password), 11);
    await sql`update mindivo_admins set pass_hash = ${pass} where id = ${admin.id}`;
    await sql`delete from mindivo_admin_sessions where admin_id = ${admin.id}`;
    await startSession(res, admin.id);
    return [200, { ok: true }];
  },

  // ---------- overview ----------
  async overview() {
    const [v] = await sql`select count(*) filter (where status='live')::int as live, count(*) filter (where status='soon')::int as soon, count(*) filter (where status='hidden')::int as hidden from mindivo_videos`;
    const [s] = await sql`select count(*)::int as total, count(*) filter (where created_at > now() - interval '7 days')::int as week from mindivo_subscribers`;
    const [vt] = await sql`select count(*)::int as total from mindivo_votes`;
    const [bk] = await sql`select count(*)::int as total from mindivo_books where status <> 'hidden'`;
    const stats = await sql`select to_char(day,'YYYY-MM-DD') as day, event, n from mindivo_popup_stats where day > (now() at time zone 'Asia/Dhaka')::date - 14 order by day`;
    return [200, { videos: v, subscribers: s, votes: vt.total, books: bk.total, popup: stats }];
  },

  // ---------- videos ----------
  async videos_list() {
    return [200, { rows: await sql`select id, episode, series, series_en, title, title_en, status, video_url, thumb_url from mindivo_videos order by series, episode` }];
  },
  async videos_save(b) {
    const v = {
      episode: int(b.episode, null), series: str(b.series, 120), series_en: str(b.series_en, 120),
      title: str(b.title, 200), title_en: str(b.title_en, 200), status: oneOf(b.status, ['live', 'soon', 'hidden'], 'live'),
      video_url: url(b.video_url), thumb_url: url(b.thumb_url),
    };
    if (v.episode == null || !v.series || !v.title) return [400, { error: 'missing' }];
    if (v.status === 'live' && !v.video_url) return [400, { error: 'need_video' }];
    if (b.id) {
      const r = await sql`update mindivo_videos set episode=${v.episode}, series=${v.series}, series_en=${v.series_en}, title=${v.title}, title_en=${v.title_en},
                status=${v.status}, video_url=${v.video_url}, thumb_url=${v.thumb_url} where id=${int(b.id, 0)} returning id`;
      if (!r.length) return [404, { error: 'not_found' }];
    } else {
      await sql`insert into mindivo_videos (episode, series, series_en, title, title_en, status, video_url, thumb_url)
                values (${v.episode}, ${v.series}, ${v.series_en}, ${v.title}, ${v.title_en}, ${v.status}, ${v.video_url}, ${v.thumb_url})`;
    }
    return A.videos_list();
  },
  async videos_delete(b) { await sql`delete from mindivo_videos where id = ${int(b.id, 0)}`; return A.videos_list(); },

  // ---------- books ----------
  async books_list() {
    const rows = await sql`select b.*, coalesce(v.n,0)::int as votes from mindivo_books b
                           left join (select book, count(*) n from mindivo_votes group by book) v on v.book = b.slug order by b.sort, b.id`;
    return [200, { rows }];
  },
  async books_save(b) {
    const k = {
      slug: (str(b.slug, 60) || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, ''),
      status: oneOf(b.status, ['live', 'next', 'hidden'], 'next'), sort: int(b.sort, 100),
      bg: color(b.bg, '#0E1A2B'), fg: color(b.fg, '#F2EBDC'),
      title: str(b.title, 120), title_en: str(b.title_en, 120), author: str(b.author, 120), author_en: str(b.author_en, 120),
      topic: str(b.topic, 60), topic_en: str(b.topic_en, 60),
    };
    if (!k.slug || !k.title) return [400, { error: 'missing' }];
    if (b.id) {
      const r = await sql`update mindivo_books set slug=${k.slug}, status=${k.status}, sort=${k.sort}, bg=${k.bg}, fg=${k.fg}, title=${k.title}, title_en=${k.title_en},
                author=${k.author}, author_en=${k.author_en}, topic=${k.topic}, topic_en=${k.topic_en} where id=${int(b.id, 0)} returning id`;
      if (!r.length) return [404, { error: 'not_found' }];
    } else {
      const r = await sql`insert into mindivo_books (slug, status, sort, bg, fg, title, title_en, author, author_en, topic, topic_en)
                values (${k.slug}, ${k.status}, ${k.sort}, ${k.bg}, ${k.fg}, ${k.title}, ${k.title_en}, ${k.author}, ${k.author_en}, ${k.topic}, ${k.topic_en})
                on conflict (slug) do nothing returning id`;
      if (!r.length) return [409, { error: 'slug_exists' }];
    }
    return A.books_list();
  },
  async books_delete(b) {
    const r = await sql`delete from mindivo_books where id = ${int(b.id, 0)} returning slug`;
    if (r.length) await sql`delete from mindivo_votes where book = ${r[0].slug}`;
    return A.books_list();
  },
  async votes_reset(b) {
    if (b.slug) await sql`delete from mindivo_votes where book = ${String(b.slug)}`; else await sql`delete from mindivo_votes`;
    return A.books_list();
  },

  // ---------- pop-up, banner ----------
  async settings_get() {
    const rows = await sql`select key, value from mindivo_popup`;
    const out = { ...popup.DEFAULTS };
    for (const r of rows) if (r.key in out) out[r.key] = popup.typed(r.key, r.value);
    return [200, { settings: out }];
  },
  async settings_save(b) {
    const s = b.settings && typeof b.settings === 'object' ? b.settings : {};
    for (const [k, v] of Object.entries(s)) {
      if (!(k in popup.DEFAULTS)) continue;
      let val = String(v ?? '').slice(0, 600);
      if ((k === 'url' || k === 'banner_url') && val && !/^https:\/\//.test(val)) return [400, { error: 'bad_url' }];
      await sql`insert into mindivo_popup (key, value) values (${k}, ${val}) on conflict (key) do update set value = excluded.value`;
    }
    return A.settings_get();
  },

  // ---------- library ----------
  async library_list() {
    const rows = await sql`select slug, sort, status, meta, jsonb_array_length(parts)::int as chapters, to_char(updated_at at time zone 'Asia/Dhaka','YYYY-MM-DD HH24:MI') as updated from mindivo_library order by sort, slug`;
    return [200, { rows }];
  },
  async library_get(b) {
    const r = (await sql`select slug, sort, status, meta, parts from mindivo_library where slug = ${String(b.slug || '')}`)[0];
    return r ? [200, { book: r }] : [404, { error: 'not_found' }];
  },
  async library_save(b) {
    const old = str(b.old_slug, 80);
    const slug = (str(b.slug, 80) || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    const m = b.meta && typeof b.meta === 'object' ? b.meta : {};
    const meta = {
      kind: oneOf(m.kind, ['summary', 'full'], 'summary'),
      title: str(m.title, 150), title_en: str(m.title_en, 150), author: str(m.author, 150), author_en: str(m.author_en, 150),
      bg: color(m.bg, '#0E1A2B'), fg: color(m.fg, '#B8975A'),
      blurb: str(m.blurb, 400), blurb_en: str(m.blurb_en, 400), note: str(m.note, 600), note_en: str(m.note_en, 600),
      buy: m.buy ? url(m.buy) : null,
    };
    if (!slug || !meta.title) return [400, { error: 'missing' }];
    const lines = (v, max) => (Array.isArray(v) ? v : String(v || '').split(/\n/)).map(x => String(x).trim()).filter(Boolean).slice(0, max);
    const paras = v => (Array.isArray(v) ? v : String(v || '').split(/\n\s*\n/)).map(x => String(x).replace(/\s+$/, '').replace(/^\s+/, '')).filter(Boolean).slice(0, 400).map(x => x.slice(0, 8000));
    const parts = (Array.isArray(b.parts) ? b.parts : []).slice(0, 300).map((p, i) => ({
      part: str(p.part, 150), part_en: str(p.part_en, 150), n: int(p.n, i), title: str(p.title, 200) || '—', title_en: str(p.title_en, 200),
      body: paras(p.body), points: lines(p.points, 20), todo: str(p.todo, 600),
      paras_bn: paras(p.paras_bn), paras_en: paras(p.paras_en),
    }));
    const status = oneOf(b.status, ['live', 'hidden'], 'live'), sort = int(b.sort, 100);
    if (old && old !== slug) await sql`delete from mindivo_library where slug = ${old}`;
    await sql`insert into mindivo_library (slug, sort, status, meta, parts, updated_at) values (${slug}, ${sort}, ${status}, ${JSON.stringify(meta)}::jsonb, ${JSON.stringify(parts)}::jsonb, now())
              on conflict (slug) do update set sort = excluded.sort, status = excluded.status, meta = excluded.meta, parts = excluded.parts, updated_at = now()`;
    return A.library_list();
  },
  async library_delete(b) { await sql`delete from mindivo_library where slug = ${String(b.slug || '')}`; return A.library_list(); },

  // ---------- page text ----------
  async site_get() {
    const rows = await sql`select key, bn, en from mindivo_site_text`;
    const out = {}; for (const r of rows) out[r.key] = { bn: r.bn, en: r.en };
    return [200, { text: out }];
  },
  async site_save(b) {
    const t = b.text && typeof b.text === 'object' ? b.text : {};
    for (const [k, v] of Object.entries(t)) {
      if (!/^[a-z0-9_]{1,40}$/.test(k)) continue;
      const bn = v && v.bn != null ? String(v.bn).slice(0, 6000) : null, en = v && v.en != null ? String(v.en).slice(0, 6000) : null;
      if (k === 'yt_url' && bn && !/^https:\/\/(www\.)?youtube\.com\//.test(bn)) return [400, { error: 'bad_url' }];
      if (!bn && !en) await sql`delete from mindivo_site_text where key = ${k}`;
      else await sql`insert into mindivo_site_text (key, bn, en) values (${k}, ${bn}, ${en}) on conflict (key) do update set bn = excluded.bn, en = excluded.en`;
    }
    return A.site_get();
  },

  // ---------- subscribers ----------
  async subs_list() {
    return [200, { rows: await sql`select id, email, lang, to_char(created_at at time zone 'Asia/Dhaka','YYYY-MM-DD HH24:MI') as at from mindivo_subscribers order by created_at desc limit 2000` }];
  },
  async subs_delete(b) { await sql`delete from mindivo_subscribers where id = ${int(b.id, 0)}`; return A.subs_list(); },

  // ---------- certificates ----------
  async certs_list() {
    const rows = await sql`select id, slug, name, score, total, revoked, to_char(created_at at time zone 'Asia/Dhaka','YYYY-MM-DD HH24:MI') as at from mindivo_certificates order by created_at desc limit 2000`;
    const [st] = await sql`select count(*)::int as tries, count(*) filter (where score is not null)::int as finished from mindivo_quiz_attempts`;
    return [200, { rows, stats: st }];
  },
  async certs_revoke(b) {
    await sql`update mindivo_certificates set revoked = ${!!b.revoked} where id = ${String(b.id || '')}`;
    return A.certs_list();
  },
};

const OPEN = new Set(['setup', 'login']);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  try {
    await setup();
    await videos.setup();
    await popup.setup();
    await library.setup();
    await site.setup();
    await cert.setup();
    if (req.method === 'GET') {
      if (String(req.query.action) !== 'me') return res.status(400).json({ error: 'action' });
      const a = await currentAdmin(req);
      const [{ n }] = await sql`select count(*)::int as n from mindivo_admins`;
      return res.status(200).json({ admin: a ? { email: a.email } : null, needsSetup: n === 0 });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    if (!String(req.headers['content-type'] || '').includes('application/json')) return res.status(415).json({ error: 'json' });
    const b = body(req);
    const action = String(b.action || '').replace('.', '_');
    const fn = Object.prototype.hasOwnProperty.call(A, action) ? A[action] : null;
    if (!fn) return res.status(400).json({ error: 'action' });
    let admin = null;
    if (!OPEN.has(action)) {
      admin = await currentAdmin(req);
      if (!admin) return res.status(401).json({ error: 'signin' });
    }
    const [code, out] = await fn(b, req, res, admin);
    return res.status(code).json(out);
  } catch (e) {
    if (e && e.code === 400) return res.status(400).json({ error: e.message });
    console.error('admin error', e);
    return res.status(500).json({ error: 'server' });
  }
};
