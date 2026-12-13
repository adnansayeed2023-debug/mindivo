// GET  /api/popup                 -> pop-up and announcement-bar settings (edit them in /admin)
// POST /api/popup {event}         -> counts 'shown' | 'click' | 'close' for today
const { neon } = require('@neondatabase/serverless');
const sql = neon(process.env.DATABASE_URL);

const DEFAULTS = {
  enabled: true,
  delay_seconds: 20,
  scroll_percent: 45,
  hide_days: 2,
  url: 'https://www.youtube.com/@mindivo.bangla-r1g?sub_confirmation=1',
  text_bn: 'ভিডিও ভালো লাগলে চ্যানেলটি সাবস্ক্রাইব করুন। প্রতিদিন রাত ৮টায় নতুন পর্ব আসছে।',
  text_en: 'Enjoying the videos? Subscribe to the channel. A new episode drops every night at 8 PM.',
  button_bn: 'সাবস্ক্রাইব করুন',
  button_en: 'Subscribe',
  release_hour: 20,
  banner_enabled: false,
  banner_bn: 'নতুন পর্ব প্রতিদিন রাত ৮টায়। চ্যানেলটি সাবস্ক্রাইব করে রাখুন!',
  banner_en: 'New episode every night at 8 PM. Subscribe to the channel!',
  banner_url: 'https://www.youtube.com/@mindivo.bangla-r1g?sub_confirmation=1',
};

let ready = null;
function setup() {
  ready = ready || (async () => {
    await sql`create table if not exists mindivo_popup (
      key   text primary key,
      value text not null
    )`;
    for (const [k, v] of Object.entries(DEFAULTS)) {
      await sql`insert into mindivo_popup (key, value) values (${k}, ${String(v)}) on conflict (key) do nothing`;
    }
    await sql`create table if not exists mindivo_popup_stats (
      day    date not null default (now() at time zone 'Asia/Dhaka')::date,
      event  text not null,
      n      int  not null default 0,
      primary key (day, event)
    )`;
  })().catch(e => { ready = null; throw e; });
  return ready;
}

function typed(k, v) {
  const d = DEFAULTS[k];
  if (typeof d === 'boolean') return v === 'true' || v === '1';
  if (typeof d === 'number') { const n = Number(v); return Number.isFinite(n) ? n : d; }
  return v;
}

const handler = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await setup();
    if (req.method === 'POST') {
      let b = req.body;
      if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
      const ev = String((b && b.event) || '');
      if (!['shown', 'click', 'close'].includes(ev)) return res.status(400).json({ error: 'event' });
      await sql`insert into mindivo_popup_stats (event, n) values (${ev}, 1)
                on conflict (day, event) do update set n = mindivo_popup_stats.n + 1`;
      return res.status(200).json({ ok: true });
    }
    if (req.method !== 'GET') return res.status(405).json({ error: 'method' });
    const rows = await sql`select key, value from mindivo_popup`;
    const out = { ...DEFAULTS };
    for (const r of rows) if (r.key in DEFAULTS) out[r.key] = typed(r.key, r.value);
    return res.status(200).json(out);
  } catch (e) {
    console.error('popup error', e);
    return res.status(500).json({ error: 'server' });
  }
};
module.exports = handler;
module.exports.DEFAULTS = DEFAULTS;
module.exports.setup = setup;
module.exports.typed = typed;
