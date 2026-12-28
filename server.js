#!/usr/bin/env node
'use strict';
// Local shop server: serves the site files and the /api/* shop admin, with no Cloudflare needed.
// Data is stored in ./data (products, admins, sessions, photos).

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const IMAGES = path.join(DATA, 'images');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PRODUCTS_FILE = path.join(DATA, 'products.json');
const ADMINS_FILE = path.join(DATA, 'admins.json');
const SESSIONS_FILE = path.join(DATA, 'sessions.json');
const CODE_FILE = path.join(DATA, 'setup-code.txt');
const SESSION_DAYS = 7;
const MAX_BODY = 3_000_000;

fs.mkdirSync(IMAGES, { recursive: true });

// ---------- small helpers ----------
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}
function send(res, code, text, headers = {}) {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', ...headers });
  res.end(text);
}
function J(res, code, data, headers = {}) {
  const b = Buffer.from(JSON.stringify(data));
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': b.length, ...headers });
  res.end(b);
}
function same(a, b) {
  a = Buffer.from(String(a)); b = Buffer.from(String(b));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
const UN = /^[a-z0-9_.-]{3,30}$/;
const okPw = (p) => typeof p === 'string' && p.length >= 10 && p.length <= 200;

// ---------- storage ----------
function setupCode() {
  if (process.env.SETUP_CODE) return process.env.SETUP_CODE;
  if (!fs.existsSync(CODE_FILE)) fs.writeFileSync(CODE_FILE, crypto.randomBytes(6).toString('hex') + '\n');
  return fs.readFileSync(CODE_FILE, 'utf8').trim();
}
const admins = () => readJson(ADMINS_FILE, {});
function hashPw(pw, salt) {
  return crypto.pbkdf2Sync(pw, salt, 100000, 32, 'sha256').toString('hex');
}
function mkAdmin(username, pw, role) {
  const list = admins();
  const salt = crypto.randomBytes(16);
  list[username] = { u: username, role, salt: salt.toString('hex'), hash: hashPw(pw, salt) };
  writeJson(ADMINS_FILE, list);
}
function sessions() {
  const all = readJson(SESSIONS_FILE, {});
  const now = Date.now();
  const out = {};
  for (const k of Object.keys(all)) if (all[k] && all[k].exp > now) out[k] = all[k];
  return out;
}
function who(req) {
  const m = /(?:^|;\s*)s=([\w-]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  const sess = sessions();
  const s = sess[m[1]];
  if (!s) return null;
  const a = admins()[s.u];
  return a ? { u: a.u, role: a.role, tok: m[1] } : null;
}
function cookieAttrs(req, url) {
  const https = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https'
    || !/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(url.hostname);
  return (https ? 'Secure; ' : '') + 'HttpOnly; SameSite=Strict; Path=/';
}
function body(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Request is too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('Bad request body')); }
    });
    req.on('error', reject);
  });
}
function clean(list) {
  if (!Array.isArray(list) || list.length > 100) throw new Error('Bad product list');
  return list.map((p) => {
    const name = String(p.name || '').trim().slice(0, 100);
    const price = Number(p.price);
    if (!name || !isFinite(price) || price < 0 || price > 100000) throw new Error('Each product needs a name and a valid price');
    const photo = String(p.photo || ''), stripe = String(p.stripe || '').trim();
    if (photo && !/^\/api\/img\/[\w-]+$/.test(photo) && !/^https:\/\//.test(photo)) throw new Error('Bad photo');
    if (stripe && !/^https:\/\/(buy|checkout)\.stripe\.com\/[\w\-./?=&%]*$/.test(stripe)) throw new Error('The Stripe link must start with https://buy.stripe.com/');
    return { name, price, description: String(p.description || '').slice(0, 600), photo, stripe, active: p.active !== false };
  });
}

// Login rate limit (in memory): 10 failed tries per 15 minutes per address.
const fails = new Map();
function failCount(ip) {
  const f = fails.get(ip);
  if (!f || f.exp < Date.now()) return 0;
  return f.n;
}
function addFail(ip) {
  const f = fails.get(ip);
  const n = (f && f.exp > Date.now() ? f.n : 0) + 1;
  fails.set(ip, { n, exp: Date.now() + 15 * 60 * 1000 });
}

// ---------- API ----------
async function api(req, res, url) {
  const M = req.method;
  const p = url.pathname.slice(5).split('/');
  const r = p[0];
  try {
    if (M !== 'GET' && M !== 'HEAD') {
      // Block requests from other sites. A browser cannot add the x-requested-with
      // header to a request from another site without our permission (we send no CORS
      // headers), and our own admin page always sends it. We do not compare Origin to
      // Host, because preview proxies rewrite the Host header.
      if (req.headers['x-requested-with'] !== 'shop') {
        console.log(`blocked ${M} ${url.pathname}: no x-requested-with header, origin=${req.headers.origin || '(none)'}`);
        return J(res, 403, { error: 'Blocked' });
      }
    }

    if (r === 'products' && M === 'GET') {
      let list = readJson(PRODUCTS_FILE, null);
      if (!Array.isArray(list)) {
        const seed = readJson(path.join(ROOT, 'products.json'), { products: [] });
        list = Array.isArray(seed.products) ? seed.products : [];
      }
      return J(res, 200, { products: list });
    }

    if (r === 'img' && M === 'GET') {
      const id = p[1] || '';
      if (!/^[\w-]+$/.test(id)) return send(res, 404, 'Not found');
      try {
        const buf = fs.readFileSync(path.join(IMAGES, id));
        const type = fs.readFileSync(path.join(IMAGES, id + '.type'), 'utf8').trim();
        res.writeHead(200, { 'content-type': type, 'cache-control': 'public, max-age=86400', 'content-length': buf.length });
        return res.end(buf);
      } catch { return send(res, 404, 'Not found'); }
    }

    if (r === 'status') return J(res, 200, { needsSetup: Object.keys(admins()).length === 0 });

    if (r === 'setup' && M === 'POST') {
      if (Object.keys(admins()).length) return J(res, 403, { error: 'Already set up' });
      const b = await body(req);
      if (!same(b.code || '', setupCode())) return J(res, 403, { error: 'Wrong setup code' });
      const u = String(b.username || '').toLowerCase();
      if (!UN.test(u) || !okPw(b.password)) return J(res, 400, { error: 'Username: 3 to 30 letters or numbers. Password: at least 10 characters.' });
      mkAdmin(u, b.password, 'owner');
      return J(res, 200, { ok: true });
    }

    if (r === 'login' && M === 'POST') {
      const ip = req.socket.remoteAddress || 'x';
      if (failCount(ip) >= 10) return J(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
      const b = await body(req);
      const u = String(b.username || '').toLowerCase();
      const a = UN.test(u) ? admins()[u] : null;
      const pw = String(b.password || '').slice(0, 200);
      const ok = a && same(hashPw(pw, Buffer.from(a.salt, 'hex')), a.hash);
      if (!ok) {
        addFail(ip);
        return J(res, 401, { error: 'Wrong username or password' });
      }
      const t = crypto.randomBytes(32).toString('base64url');
      const sess = sessions();
      sess[t] = { u: a.u, exp: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000 };
      writeJson(SESSIONS_FILE, sess);
      return J(res, 200, { ok: true, username: a.u, role: a.role }, { 'set-cookie': `s=${t}; ${cookieAttrs(req, url)}; Max-Age=${SESSION_DAYS * 24 * 3600}` });
    }

    const me = who(req);
    if (r === 'me') return me ? J(res, 200, { username: me.u, role: me.role }) : J(res, 401, { error: 'Not signed in' });

    if (r === 'logout' && M === 'POST') {
      if (me) {
        const sess = sessions();
        delete sess[me.tok];
        writeJson(SESSIONS_FILE, sess);
      }
      return J(res, 200, { ok: true }, { 'set-cookie': `s=; ${cookieAttrs(req, url)}; Max-Age=0` });
    }

    if (!me) return J(res, 401, { error: 'Not signed in' });

    if (r === 'products' && M === 'PUT') {
      const b = await body(req);
      writeJson(PRODUCTS_FILE, clean(b.products));
      return J(res, 200, { ok: true });
    }

    if (r === 'img' && M === 'POST') {
      const b = await body(req);
      const d = String(b.data || '');
      const m = d.length < 1500000 && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(d);
      if (!m) throw new Error('Photo must be a JPEG, PNG or WebP under about 1 MB');
      const id = crypto.randomBytes(9).toString('base64url');
      fs.writeFileSync(path.join(IMAGES, id), Buffer.from(m[2], 'base64'));
      fs.writeFileSync(path.join(IMAGES, id + '.type'), m[1]);
      return J(res, 200, { url: '/api/img/' + id });
    }

    if (r === 'password' && M === 'POST') {
      const b = await body(req);
      const a = admins()[me.u];
      if (!a || !same(hashPw(String(b.current || '').slice(0, 200), Buffer.from(a.salt, 'hex')), a.hash)) {
        return J(res, 403, { error: 'Your current password is wrong' });
      }
      if (!okPw(b.next)) return J(res, 400, { error: 'The new password needs at least 10 characters' });
      mkAdmin(me.u, b.next, a.role);
      return J(res, 200, { ok: true });
    }

    if (r === 'admins') {
      if (me.role !== 'owner') return J(res, 403, { error: 'Only the owner can manage admins' });
      if (M === 'GET') {
        const list = Object.values(admins()).map((a) => ({ username: a.u, role: a.role }));
        return J(res, 200, { admins: list });
      }
      if (M === 'POST') {
        const b = await body(req);
        const u = String(b.username || '').toLowerCase();
        if (!UN.test(u) || !okPw(b.password)) return J(res, 400, { error: 'Username: 3 to 30 letters or numbers. Password: at least 10 characters.' });
        if (admins()[u]) return J(res, 409, { error: 'That username is taken' });
        mkAdmin(u, b.password, 'admin');
        return J(res, 200, { ok: true });
      }
      if (M === 'DELETE') {
        const u = decodeURIComponent(p[1] || '');
        const list = admins();
        const a = list[u];
        if (!a) return J(res, 404, { error: 'No such admin' });
        if (a.role === 'owner') return J(res, 400, { error: 'The owner cannot be removed' });
        delete list[u];
        writeJson(ADMINS_FILE, list);
        return J(res, 200, { ok: true });
      }
    }

    return J(res, 404, { error: 'Not found' });
  } catch (e) {
    return J(res, 400, { error: e.message || 'Error' });
  }
}

// ---------- static files ----------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.avif': 'image/avif', '.txt': 'text/plain; charset=utf-8',
};
const BLOCKED = new Set(['_worker.js', 'server.js', 'package.json', 'package-lock.json']);

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Bad request'); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.resolve(ROOT, '.' + path.posix.normalize(p));
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden');
  const rel = path.relative(ROOT, file);
  const parts = rel.split(path.sep);
  if (parts[0] === 'data' || parts[0] === '.git' || parts.some((s) => s.startsWith('.')) || BLOCKED.has(rel)) {
    return send(res, 404, 'Not found');
  }
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) return send(res, 404, 'Not found');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    res.writeHead(200, { 'content-type': type, 'content-length': buf.length, 'cache-control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://' + (req.headers.host || 'localhost')); }
  catch { return send(res, 400, 'Bad request'); }
  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch(() => J(res, 500, { error: 'Server error' }));
  } else {
    serveStatic(req, res, url);
  }
});

server.listen(PORT, HOST, () => {
  const firstTime = Object.keys(admins()).length === 0;
  console.log(`Chris's 3D Shop is running at http://localhost:${PORT}`);
  console.log(`Shop data is saved in ${DATA}`);
  if (firstTime) {
    console.log(`First-time setup code: ${setupCode()}`);
    console.log(`(Also saved in ${CODE_FILE})`);
  }
});
