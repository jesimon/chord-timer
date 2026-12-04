// Chord Timer server: serves the app, keeps each user's songs (state + recording) in Postgres.
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const INVITE = process.env.INVITE_CODE || ''; // optional: if set, new accounts need it (the app is open to anyone by default)
const DAILY_LIMIT = +(process.env.DAILY_SONG_LIMIT || 10);
const TZ = process.env.LIMIT_TIMEZONE || 'America/Chicago';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !/localhost|127\.0\.0\.1|@\/|host=\//.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : false,
});

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      pass_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS songs (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Untitled song',
      state JSONB NOT NULL DEFAULT '{}'::jsonb,
      audio BYTEA,
      audio_name TEXT,
      audio_type TEXT,
      audio_size INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS songs_user_updated ON songs (user_id, updated_at DESC);
    -- ready for paid plans later (Stripe): everyone is on 'free' for now
    ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_renews_at TIMESTAMPTZ;
  `);
}

// ---- passwords and sessions (no extra dependencies) ----
const hashPass = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex'); };
const checkPass = (pw, stored) => { const [salt, h] = stored.split(':'); const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, salt, 64); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const sign = (v) => v + '.' + crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
const unsign = (s) => { if (!s) return null; const i = s.lastIndexOf('.'); if (i < 0) return null; const v = s.slice(0, i); return sign(v) === s ? v : null; };
const cookieOf = (req, name) => { const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '=')); return m ? decodeURIComponent(m.slice(name.length + 1)) : null; };
function setSession(res, uid) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `ct_session=${encodeURIComponent(sign(String(uid)))}; HttpOnly; Path=/; SameSite=Lax; Max-Age=31536000${secure}`);
}
function auth(req, res, next) {
  const uid = +unsign(cookieOf(req, 'ct_session'));
  if (!uid) return res.status(401).json({ error: 'Please sign in.' });
  req.uid = uid; next();
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(500).json({ error: 'Something went wrong on the server.' }); });

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.post('/api/signup', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().toLowerCase(), pw = String(req.body.password || '');
  if (INVITE && req.body.invite !== INVITE) return res.status(403).json({ error: 'That invite code is not right.' });
  if (!/^[a-z0-9._@-]{2,60}$/.test(name)) return res.status(400).json({ error: 'Use 2 to 60 letters, numbers, dots, dashes or @ for your name.' });
  if (pw.length < 6) return res.status(400).json({ error: 'Use a password of at least 6 characters.' });
  try {
    const r = await pool.query('INSERT INTO users (name, pass_hash) VALUES ($1, $2) RETURNING id', [name, hashPass(pw)]);
    setSession(res, r.rows[0].id); res.json({ name });
  } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'That name is taken. Sign in instead?' }); throw e; }
}));
app.post('/api/login', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().toLowerCase();
  const r = await pool.query('SELECT id, pass_hash FROM users WHERE name = $1', [name]);
  if (!r.rows[0] || !checkPass(String(req.body.password || ''), r.rows[0].pass_hash)) return res.status(401).json({ error: 'That name and password do not match.' });
  setSession(res, r.rows[0].id); res.json({ name });
}));
app.post('/api/logout', (req, res) => { res.setHeader('Set-Cookie', 'ct_session=; Path=/; Max-Age=0'); res.json({ ok: true }); });
app.get('/api/me', auth, wrap(async (req, res) => {
  const r = await pool.query('SELECT name FROM users WHERE id = $1', [req.uid]);
  if (!r.rows[0]) return res.status(401).json({ error: 'Please sign in.' });
  res.json({ name: r.rows[0].name, ...(await usage(req.uid)) });
}));

async function usage(uid) {
  const r = await pool.query(`SELECT count(*)::int AS n FROM songs WHERE user_id = $1 AND (created_at AT TIME ZONE $2)::date = (now() AT TIME ZONE $2)::date`, [uid, TZ]);
  return { songsToday: r.rows[0].n, dailyLimit: DAILY_LIMIT };
}

// ---- songs ----
app.get('/api/songs', auth, wrap(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const r = await pool.query(
    `SELECT id, title, audio_name, (audio IS NOT NULL) AS has_audio, created_at, updated_at FROM songs
     WHERE user_id = $1 AND ($2 = '' OR title ILIKE '%' || $2 || '%' OR coalesce(audio_name, '') ILIKE '%' || $2 || '%')
     ORDER BY updated_at DESC LIMIT 200`, [req.uid, q]);
  res.json({ songs: r.rows, ...(await usage(req.uid)) });
}));
app.post('/api/songs', auth, wrap(async (req, res) => {
  const u = await usage(req.uid);
  if (u.songsToday >= DAILY_LIMIT) return res.status(429).json({ error: `You can start up to ${DAILY_LIMIT} new songs a day. You can keep working on the ones you have, and add more tomorrow.`, ...u });
  const title = String(req.body.title || 'Untitled song').slice(0, 200) || 'Untitled song';
  const r = await pool.query('INSERT INTO songs (user_id, title, state) VALUES ($1, $2, $3) RETURNING id, title, created_at, updated_at', [req.uid, title, req.body.state || {}]);
  res.json({ song: r.rows[0], ...(await usage(req.uid)) });
}));
app.get('/api/songs/:id', auth, wrap(async (req, res) => {
  const r = await pool.query('SELECT id, title, state, audio_name, audio_type, audio_size, (audio IS NOT NULL) AS has_audio, updated_at FROM songs WHERE id = $1 AND user_id = $2', [+req.params.id, req.uid]);
  if (!r.rows[0]) return res.status(404).json({ error: 'Song not found.' });
  res.json({ song: r.rows[0] });
}));
app.put('/api/songs/:id', auth, wrap(async (req, res) => {
  const sets = [], vals = [+req.params.id, req.uid];
  if (req.body.state && typeof req.body.state === 'object') { vals.push(req.body.state); sets.push(`state = $${vals.length}`); }
  if (typeof req.body.title === 'string') { vals.push(req.body.title.slice(0, 200) || 'Untitled song'); sets.push(`title = $${vals.length}`); }
  if (!sets.length) return res.json({ ok: true });
  const r = await pool.query(`UPDATE songs SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING updated_at`, vals);
  if (!r.rows[0]) return res.status(404).json({ error: 'Song not found.' });
  res.json({ ok: true, updated_at: r.rows[0].updated_at });
}));
app.delete('/api/songs/:id', auth, wrap(async (req, res) => {
  await pool.query('DELETE FROM songs WHERE id = $1 AND user_id = $2', [+req.params.id, req.uid]);
  res.json({ ok: true });
}));
app.put('/api/songs/:id/audio', auth, express.raw({ type: () => true, limit: '40mb' }), wrap(async (req, res) => {
  if (!req.body || !req.body.length) return res.status(400).json({ error: 'No audio received.' });
  const name = String(req.headers['x-file-name'] ? decodeURIComponent(req.headers['x-file-name']) : 'recording').slice(0, 200);
  const r = await pool.query('UPDATE songs SET audio = $3, audio_name = $4, audio_type = $5, audio_size = $6, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING id',
    [+req.params.id, req.uid, req.body, name, String(req.headers['content-type'] || 'audio/mpeg').slice(0, 100), req.body.length]);
  if (!r.rows[0]) return res.status(404).json({ error: 'Song not found.' });
  res.json({ ok: true });
}));
app.get('/api/songs/:id/audio', auth, wrap(async (req, res) => {
  const r = await pool.query('SELECT audio, audio_type, audio_name FROM songs WHERE id = $1 AND user_id = $2', [+req.params.id, req.uid]);
  if (!r.rows[0] || !r.rows[0].audio) return res.status(404).end();
  res.setHeader('Content-Type', r.rows[0].audio_type || 'audio/mpeg');
  res.setHeader('X-File-Name', encodeURIComponent(r.rows[0].audio_name || 'recording'));
  res.setHeader('Cache-Control', 'private, max-age=0');
  res.end(r.rows[0].audio);
}));

// ---- the app itself ----
const noCache = (res, p) => { if (/\.(html|js|json)$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); };
app.use(express.static(__dirname, { index: 'index.html', setHeaders: noCache, dotfiles: 'ignore' }));

migrate().then(() => app.listen(PORT, () => console.log('Chord Timer listening on ' + PORT))).catch((e) => { console.error('Database setup failed', e); process.exit(1); });
