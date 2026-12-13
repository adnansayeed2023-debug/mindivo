// GET /api/site -> page-text overrides for the home page {key: {bn, en}} and structured blocks (edited in /admin → Page text).
const { sql } = require('./_db');

let ready = null;
function setup() {
  ready = ready || sql`create table if not exists mindivo_site_text (
      key  text primary key,
      bn   text,
      en   text
    )`.catch(e => { ready = null; throw e; });
  return ready;
}

const handler = async (req, res) => {
  try {
    await setup();
    const rows = await sql`select key, bn, en from mindivo_site_text`;
    const out = {};
    for (const r of rows) out[r.key] = { bn: r.bn, en: r.en };
    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=60');
    return res.status(200).json(out);
  } catch (e) {
    console.error('site error', e);
    return res.status(500).json({ error: 'server' });
  }
};
module.exports = handler;
module.exports.setup = setup;
