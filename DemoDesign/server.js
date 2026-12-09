// Play Gate demo server — zero dependencies (Node 18+).
// Demonstrates: activation-key authentication, signed session tokens,
// tier-based entitlements, one-time signed download URLs, SHA-256 integrity, rate limiting, audit log.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 4173;
const SECRET = process.env.PG_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL = 60 * 60;      // seconds
const TICKET_TTL = 60;            // seconds
const ROOT = __dirname;

const keys = JSON.parse(fs.readFileSync(path.join(ROOT, 'keys.json'), 'utf8'));
const games = JSON.parse(fs.readFileSync(path.join(ROOT, 'games.json'), 'utf8'));

// Pre-compute size + checksum of every package.
for (const g of games) {
  const p = path.join(ROOT, 'files', g.file);
  if (!fs.existsSync(p)) { console.error('Missing package', p, '- run: python make-packges.py'); process.exit(1); }
  g.size = fs.statSync(p).size;
  g.sha256 = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

const TIER_RANK = { free: 1, plus: 2 };
const canAccess = (userTier, gameTier) => TIER_RANK[userTier] >= TIER_RANK[gameTier];

// ---------- helpers ----------
const b64u = (b) => Buffer.from(b).toString('base64url');
const sign = (obj) => {
  const body = b64u(JSON.stringify(obj));
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + mac;
};
const verify = (token) => {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expect = crypto.createHmac('sha256', SECRET).update(body).digest();
  let given;
  try { given = Buffer.from(mac, 'base64url'); } catch { return null; }
  if (given.length !== expect.length || !crypto.timingSafeEqual(given, expect)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (!payload.exp || payload.exp < Date.now() / 1000) return null;
  return payload;
};
const sha256hex = (s) => crypto.createHash('sha256').update(s).digest();

const audit = (event, detail) => {
  const line = JSON.stringify({ t: new Date().toISOString(), event, ...detail }) + '\n';
  fs.appendFile(path.join(ROOT, 'audit.log'), line, () => {});
};

// Login rate limit: 5 attempts / minute / IP
const attempts = new Map();
const limited = (ip) => {
  const now = Date.now();
  const a = attempts.get(ip) || { n: 0, reset: now + 60000 };
  if (now > a.reset) { a.n = 0; a.reset = now + 60000; }
  a.n++;
  attempts.set(ip, a);
  return a.n > 5;
};

const usedTickets = new Set(); // one-time use

const json = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
const readBody = (req) => new Promise((resolve, reject) => {
  let data = '';
  req.on('data', (c) => { data += c; if (data.length > 4096) { reject(new Error('too large')); req.destroy(); } });
  req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
});
const authed = (req) => {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? verify(h.slice(7)) : null;
};
const publicGame = (g, tier) => ({
  id: g.id, title: g.title, tagline: g.tagline, description: g.description, genre: g.genre,
  version: g.version, released: g.released, requirements: g.requirements, file: g.file,
  size: g.size, sha256: g.sha256, tier: g.tier, locked: !canAccess(tier, g.tier),
});

const PUBLIC_FILES = new Set(['/index.html', '/app.js', '/style.css']);

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const ip = req.socket.remoteAddress;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:");

  try {
    // Login: exchange activation key for a session token
    if (req.method === 'POST' && url.pathname === '/api/login') {
      if (limited(ip)) { audit('login_rate_limited', { ip }); return json(res, 429, { error: 'Too many attempts. Try again in a minute.' }); }
      const { key } = await readBody(req);
      const normalized = String(key || '').trim().toUpperCase();
      const digest = sha256hex(normalized);
      const match = keys.find((k) => crypto.timingSafeEqual(digest, Buffer.from(k.sha256, 'hex')));
      if (!match) { audit('login_failed', { ip }); return json(res, 401, { error: 'That activation key is not valid.' }); }
      audit('login_ok', { ip, key: match.id });
      const token = sign({ sub: match.id, tier: match.tier, label: match.label, exp: Math.floor(Date.now() / 1000) + SESSION_TTL });
      return json(res, 200, { token, tier: match.tier, label: match.label, expiresIn: SESSION_TTL });
    }

    // Library (auth required)
    if (req.method === 'GET' && url.pathname === '/api/games') {
      const s = authed(req);
      if (!s) return json(res, 401, { error: 'Not signed in.' });
      return json(res, 200, { tier: s.tier, label: s.label, games: games.map((g) => publicGame(g, s.tier)) });
    }

    // Request a short-lived, single-use download URL
    let m = url.pathname.match(/^\/api\/games\/([a-z0-9-]+)\/ticket$/);
    if (req.method === 'POST' && m) {
      const s = authed(req);
      if (!s) return json(res, 401, { error: 'Not signed in.' });
      const g = games.find((x) => x.id === m[1]);
      if (!g) return json(res, 404, { error: 'Game not found.' });
      if (!canAccess(s.tier, g.tier)) { audit('download_denied', { key: s.sub, game: g.id }); return json(res, 403, { error: 'Your key does not include this game.' }); }
      const jti = crypto.randomBytes(8).toString('hex');
      const ticket = sign({ g: g.id, sub: s.sub, jti, exp: Math.floor(Date.now() / 1000) + TICKET_TTL });
      audit('ticket_issued', { key: s.sub, game: g.id });
      return json(res, 200, { url: '/download/' + ticket, expiresIn: TICKET_TTL });
    }

    // Download via signed ticket (no bearer header needed, but ticket is single-use and expires)
    m = url.pathname.match(/^\/download\/(.+)$/);
    if (req.method === 'GET' && m) {
      const t = verify(m[1]);
      if (!t || usedTickets.has(t.jti)) return json(res, 410, { error: 'Download link expired or already used.' });
      usedTickets.add(t.jti);
      setTimeout(() => usedTickets.delete(t.jti), TICKET_TTL * 1000 + 1000);
      const g = games.find((x) => x.id === t.g);
      if (!g) return json(res, 404, { error: 'Game not found.' });
      audit('download_started', { key: t.sub, game: g.id });
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': g.size,
        'Content-Disposition': `attachment; filename="${g.file}"`,
        'X-Checksum-SHA256': g.sha256,
        'Cache-Control': 'no-store',
      });
      return fs.createReadStream(path.join(ROOT, 'files', g.file)).pipe(res);
    }

    // Static files (explicit allowlist so keys.json, server.js, audit.log, and files/ are never exposed)
    if (req.method === 'GET') {
      let rel;
      try { rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname); }
      catch { return json(res, 400, { error: 'Bad request' }); }
      if (PUBLIC_FILES.has(rel) || /^\/covers\/[a-z0-9-]+\.svg$/.test(rel)) {
        const file = path.normalize(path.join(ROOT, rel));
        if (!file.startsWith(ROOT + path.sep)) return json(res, 403, { error: 'Forbidden' });
        if (fs.existsSync(file) && fs.statSync(file).isFile()) {
          res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
          return fs.createReadStream(file).pipe(res);
        }
      }
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    json(res, 500, { error: 'Server error' });
  }
});

server.listen(PORT, () => console.log(`Play Gate running at http://localhost:${PORT}`));