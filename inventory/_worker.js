import { extraApi, cleanLines } from './api_extra.js';
import { cleanChats, readNotify, publicNotify, sendAlert, notify } from './notify.js';
const E = new TextEncoder();
const J = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } });
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rnd = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const same = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
const UN = /^[a-z0-9_.-]{3,30}$/;
const CODE = /^[A-Za-z0-9._-]{3,40}$/;
const COOKIE = 'HttpOnly; Secure; SameSite=Strict; Path=/';
const K = 'inv:';

async function pbk(pw, salt) {
  const k = await crypto.subtle.importKey('raw', E.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, k, 256));
}
async function mkUser(env, u, pw, role) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await env.INV.put(K + 'user:' + u, JSON.stringify({ u, role, salt: b64(salt), hash: await pbk(pw, salt) }));
}
async function who(req, env) {
  const m = /(?:^|;\s*)si=([\w-]+)/.exec(req.headers.get('cookie') || '');
  if (!m) return null;
  const u = await env.INV.get(K + 'sess:' + m[1]);
  if (!u) return null;
  const a = await env.INV.get(K + 'user:' + u, 'json');
  return a ? { u: a.u, role: a.role, tok: m[1] } : null;
}
const noUsers = async (env) => (await env.INV.list({ prefix: K + 'user:', limit: 1 })).keys.length === 0;
const okPw = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 200;
const intIn = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };

async function getItem(env, id) { return env.INV.get(K + 'item:' + id, 'json'); }

async function listItems(env) {
  const out = [];
  let cursor;
  do {
    const r = await env.INV.list({ prefix: K + 'item:', cursor });
    const vals = await Promise.all(r.keys.map((k) => env.INV.get(k.name, 'json')));
    for (const v of vals) if (v) out.push(v);
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  out.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  return out;
}

async function logChange(env, user, item, delta, reason) {
  const at = new Date().toISOString();
  await env.INV.put(K + 'log:' + at + ':' + rnd(5), JSON.stringify({ at, user, id: item.id, name: item.name, code: item.code, delta, qty: item.qty, reason }));
}

async function listLog(env, limit) {
  let cursor;
  let keys = [];
  do {
    const r = await env.INV.list({ prefix: K + 'log:', cursor });
    keys = keys.concat(r.keys.map((k) => k.name));
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor && keys.length < 3000);
  keys.sort();
  const recent = keys.slice(-limit).reverse();
  const vals = await Promise.all(recent.map((k) => env.INV.get(k, 'json')));
  return vals.filter(Boolean);
}

async function nextCode(env) {
  let n = Number(await env.INV.get(K + 'seq')) || 100000;
  for (let i = 0; i < 100; i++) {
    n++;
    const code = String(n);
    if (!(await env.INV.get(K + 'code:' + code))) {
      await env.INV.put(K + 'seq', String(n));
      return code;
    }
  }
  throw new Error('Could not make a new code. Try again.');
}

function optNum(v, max, dp, msg) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(msg);
  const p = Math.pow(10, dp);
  return Math.round(n * p) / p;
}

function cleanItem(b) {
  const name = String(b.name || '').trim().slice(0, 100);
  if (!name) throw new Error('Write the item name.');
  const low = intIn(b.low === undefined || b.low === '' ? 0 : b.low, 0, 1000000);
  if (low === null) throw new Error('Low stock alert must be a whole number, 0 or more.');
  const notes = String(b.notes || '').trim().slice(0, 300);
  const grams = optNum(b.grams, 100000, 1, 'Filament per print must be 0 or more.');
  const hours = optNum(b.hours, 10000, 2, 'Print time must be 0 or more.');
  const price = optNum(b.price, 1000000, 2, 'Sell price must be 0 or more.');
  return { name, low, notes, grams, hours, price };
}

function cleanOrder(b) {
  const customer = String(b.customer || '').trim().slice(0, 100);
  if (!customer) throw new Error('Write the customer name.');
  const item = String(b.item || '').trim().slice(0, 200);
  if (!item) throw new Error('Write what to print.');
  let price = null;
  if (b.price !== undefined && b.price !== null && b.price !== '') {
    price = Number(b.price);
    if (!Number.isFinite(price) || price < 0 || price > 1000000) throw new Error('Price must be 0 or more.');
    price = Math.round(price * 100) / 100;
  }
  const due = String(b.due || '').trim();
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('Due date must be a date.');
  const status = ['new', 'printing', 'done', 'picked'].includes(b.status) ? b.status : 'new';
  const notes = String(b.notes || '').trim().slice(0, 500);
  const phone = String(b.phone || '').trim().slice(0, 40);
  const address = String(b.address || '').trim().slice(0, 200);
  const lines = cleanLines(b);
  const paid = !!b.paid;
  const payMethod = ['cash', 'card', 'stripe', 'other'].includes(b.payMethod) ? b.payMethod : '';
  const paidAt = paid ? String(b.paidAt || '').slice(0, 30) : '';
  const stockDone = !!b.stockDone;
  return { customer, item, price, due, status, notes, phone, address, lines, paid, payMethod, paidAt, stockDone };
}

async function listOrders(env) {
  const out = [];
  let cursor;
  do {
    const r = await env.INV.list({ prefix: K + 'order:', cursor });
    const vals = await Promise.all(r.keys.map((k) => env.INV.get(k.name, 'json')));
    for (const v of vals) if (v) out.push(v);
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  out.sort((a, b) => (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31') || a.created.localeCompare(b.created));
  return out;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (!env.INV) return J({ error: 'Storage is not set up yet' }, 500);
    try { return await api(req, env, url); } catch (e) { return J({ error: e.message || 'Error' }, 400); }
  },
};

async function api(req, env, url) {
  const p = url.pathname.slice(5).split('/'), r = p[0], M = req.method;
  if (M !== 'GET' && M !== 'HEAD') {
    const o = req.headers.get('origin');
    if ((o && new URL(o).host !== url.host) || req.headers.get('x-requested-with') !== 'inv') return J({ error: 'Blocked' }, 403);
  }
  const body = () => req.json();

  if (r === 'status') return J({ needsSetup: await noUsers(env) });

  if (r === 'setup' && M === 'POST') {
    const b = await body();
    if (!(await noUsers(env))) return J({ error: 'Already set up. Sign in instead.' }, 403);
    if (!env.SETUP_CODE || !same(String(b.code || ''), String(env.SETUP_CODE))) return J({ error: 'Wrong setup code.' }, 403);
    const u = String(b.username || '').trim().toLowerCase();
    if (!UN.test(u) || !okPw(b.password)) return J({ error: 'Username: 3 to 30 letters or numbers. Password: at least 8 characters.' }, 400);
    await mkUser(env, u, b.password, 'owner');
    const t = rnd();
    await env.INV.put(K + 'sess:' + t, u, { expirationTtl: 604800 });
    return J({ ok: true, username: u, role: 'owner' }, 200, { 'set-cookie': `si=${t}; ${COOKIE}; Max-Age=604800` });
  }

  if (r === 'login' && M === 'POST') {
    const fk = K + 'fail:' + (req.headers.get('cf-connecting-ip') || 'x');
    const n = Number(await env.INV.get(fk)) || 0;
    if (n >= 10) return J({ error: 'Too many tries. Try again in 15 minutes.' }, 429);
    const b = await body(), u = String(b.username || '').trim().toLowerCase();
    const a = UN.test(u) ? await env.INV.get(K + 'user:' + u, 'json') : null;
    const h = await pbk(String(b.password || '').slice(0, 200), a ? ub64(a.salt) : new Uint8Array(16));
    if (!a || !same(h, a.hash)) {
      await env.INV.put(fk, String(n + 1), { expirationTtl: 900 });
      return J({ error: 'Wrong username or password.' }, 401);
    }
    const t = rnd();
    await env.INV.put(K + 'sess:' + t, a.u, { expirationTtl: 604800 });
    return J({ ok: true, username: a.u, role: a.role }, 200, { 'set-cookie': `si=${t}; ${COOKIE}; Max-Age=604800` });
  }

  const me = await who(req, env);
  if (r === 'me') return me ? J({ username: me.u, role: me.role }) : J({ error: 'Not signed in' }, 401);
  if (r === 'logout' && M === 'POST') {
    if (me) await env.INV.delete(K + 'sess:' + me.tok);
    return J({ ok: true }, 200, { 'set-cookie': `si=; ${COOKIE}; Max-Age=0` });
  }
  if (!me) return J({ error: 'Not signed in' }, 401);

  if (r === 'notify' && M === 'GET') {
    if (me.role !== 'owner') return J({ error: 'Only the owner can see phone alerts.' }, 403);
    return J(await publicNotify(env));
  }

  if (r === 'notify' && p[1] === 'test' && M === 'POST') {
    if (me.role !== 'owner') return J({ error: 'Only the owner can send a test message.' }, 403);
    const s = await readNotify(env);
    const res = await sendAlert(env, "Chris's 3D Shop: test message. Your inventory alerts work.", s);
    if (!res.ok) return J({ error: res.error || 'Could not send the message.' }, 400);
    return J({ ok: true, sent: res.sent || 1, total: res.total || 1, warning: res.error || '' });
  }

  if (r === 'notify' && p[1] === 'send' && M === 'POST') {
    if (me.role !== 'owner') return J({ error: 'Only the owner can send a message.' }, 403);
    const b = await body();
    const text = String(b.text || '').trim().slice(0, 1000);
    if (!text) return J({ error: 'Write the message first.' }, 400);
    const s = await readNotify(env);
    const res = await sendAlert(env, text, s);
    if (!res.ok) return J({ error: res.error || 'Could not send the message.' }, 400);
    return J({ ok: true, sent: res.sent || 1, total: res.total || 1, warning: res.error || '' });
  }

  if (r === 'notify' && p[1] === 'label' && M === 'POST') {
    const b = await body();
    const items = Array.isArray(b.items) ? b.items.slice(0, 8) : [];
    const parts = [];
    for (const it of items) {
      const nm = String((it && it.name) || '').trim().slice(0, 60);
      const copies = Math.max(1, Math.min(999, Math.floor(Number(it && it.copies) || 1)));
      if (nm) parts.push(copies + ' x ' + nm);
    }
    if (!parts.length) return J({ ok: true, sent: false });
    const res = await notify(env, 'labels', 'Labels made: ' + parts.join(', ') + '.');
    return J({ ok: true, sent: !!res.ok, error: res.ok ? '' : (res.error || '') });
  }

  if (r === 'notify' && p[1] === 'import' && M === 'POST') {
    const b = await body();
    const n = Math.max(1, Math.min(100000, Math.floor(Number(b.count) || 0)));
    if (!n) return J({ ok: true, sent: false });
    const res = await notify(env, 'items', 'Inventory import: ' + n + ' new item' + (n === 1 ? '' : 's') + ' added.');
    return J({ ok: true, sent: !!res.ok });
  }

  if (r === 'notify' && (M === 'PUT' || M === 'POST')) {
    if (me.role !== 'owner') return J({ error: 'Only the owner can change phone alerts.' }, 403);
    const b = await body();
    const old = await readNotify(env);
    if (b.enabled !== undefined) old.enabled = !!b.enabled;
    if (b.orders !== undefined) old.orders = !!b.orders;
    if (b.items !== undefined) old.items = !!b.items;
    if (b.labels !== undefined) old.labels = !!b.labels;
    if (b.filament !== undefined) old.filament = !!b.filament;
    if (typeof b.tgToken === 'string' && b.tgToken.trim()) old.tgToken = b.tgToken.trim().slice(0, 200);
    if (b.clearTgToken) old.tgToken = '';
    if (b.tgChats !== undefined) old.tgChats = cleanChats(b.tgChats);
    if (b.tgChat !== undefined) old.tgChats = b.tgChat ? cleanChats([b.tgChat]) : [];
    delete old.phone;
    delete old.tgChat;
    delete old.phones;
    delete old.key;
    delete old.template;
    await env.INV.put(K + 'notify', JSON.stringify(old));
    return J(await publicNotify(env));
  }

  if (r === 'items' && M === 'GET') return J({ items: await listItems(env) });

  if (r === 'items' && !p[1] && M === 'POST') {
    const b = await body(), c = cleanItem(b);
    const qty = intIn(b.qty === undefined || b.qty === '' ? 0 : b.qty, 0, 1000000);
    if (qty === null) throw new Error('Starting quantity must be a whole number, 0 or more.');
    let code = String(b.code || '').trim();
    if (code) {
      if (!CODE.test(code)) throw new Error('Barcode code: 3 to 40 letters, numbers, dots, dashes or underscores.');
      if (await env.INV.get(K + 'code:' + code)) throw new Error('That barcode code is already used by another item.');
    } else {
      code = await nextCode(env);
    }
    const now = new Date().toISOString();
    const item = { id: rnd(9), code, name: c.name, qty, low: c.low, notes: c.notes, grams: c.grams, hours: c.hours, price: c.price, created: now, updated: now };
    await env.INV.put(K + 'item:' + item.id, JSON.stringify(item));
    await env.INV.put(K + 'code:' + code, item.id);
    if (qty > 0) await logChange(env, me.u, item, qty, 'Starting count');
    if (b.silent !== true) await notify(env, 'items', 'New inventory item: ' + item.name + ' (' + qty + ' in stock' + (code ? ', code ' + code : '') + ').');
    return J({ item });
  }

  if (r === 'items' && p[1] && M === 'PUT') {
    const id = p[1], it = await getItem(env, id);
    if (!it) return J({ error: 'Item not found.' }, 404);
    const b = await body(), c = cleanItem(b);
    const code = String(b.code || '').trim();
    if (!CODE.test(code)) throw new Error('Barcode code: 3 to 40 letters, numbers, dots, dashes or underscores.');
    if (code !== it.code) {
      if (await env.INV.get(K + 'code:' + code)) throw new Error('That barcode code is already used by another item.');
      await env.INV.delete(K + 'code:' + it.code);
      await env.INV.put(K + 'code:' + code, id);
    }
    it.name = c.name;
    it.code = code;
    it.low = c.low;
    it.notes = c.notes;
    it.grams = c.grams;
    it.hours = c.hours;
    it.price = c.price;
    it.updated = new Date().toISOString();
    await env.INV.put(K + 'item:' + id, JSON.stringify(it));
    return J({ item: it });
  }

  if (r === 'items' && p[1] && M === 'DELETE') {
    if (me.role !== 'owner') return J({ error: 'Only the owner can delete items.' }, 403);
    const it = await getItem(env, p[1]);
    if (!it) return J({ error: 'Item not found.' }, 404);
    await env.INV.delete(K + 'item:' + it.id);
    await env.INV.delete(K + 'code:' + it.code);
    return J({ ok: true });
  }

  if (r === 'items' && p[2] === 'adjust' && M === 'POST') {
    const it = await getItem(env, p[1]);
    if (!it) return J({ error: 'Item not found.' }, 404);
    const b = await body();
    let delta, reason;
    if (b.qty !== undefined) {
      const q = intIn(b.qty, 0, 1000000);
      if (q === null) throw new Error('Count must be a whole number, 0 or more.');
      delta = q - it.qty;
      reason = 'Count';
    } else {
      delta = intIn(b.delta, -100000, 100000);
      if (delta === null || delta === 0) throw new Error('Change must be a whole number, not zero.');
      reason = String(b.reason || '').trim().slice(0, 60) || (delta > 0 ? 'Restocked' : 'Used or sold');
    }
    if (it.qty + delta < 0) return J({ error: 'Not enough in stock. The count is ' + it.qty + '.' }, 400);
    if (delta !== 0) {
      it.qty += delta;
      it.updated = new Date().toISOString();
      await env.INV.put(K + 'item:' + it.id, JSON.stringify(it));
      await logChange(env, me.u, it, delta, reason);
    }
    return J({ item: it });
  }

  if (r === 'orders' && !p[1] && M === 'GET') return J({ orders: await listOrders(env) });

  if (r === 'orders' && !p[1] && M === 'POST') {
    const c = cleanOrder(await body());
    const now = new Date().toISOString();
    const order = { id: rnd(9), ...c, created: now, updated: now };
    await env.INV.put(K + 'order:' + order.id, JSON.stringify(order));
    return J({ order });
  }

  if (r === 'orders' && p[1] && M === 'PUT') {
    const id = p[1], o = await env.INV.get(K + 'order:' + id, 'json');
    if (!o) return J({ error: 'Order not found.' }, 404);
    const c = cleanOrder(await body());
    Object.assign(o, c);
    o.updated = new Date().toISOString();
    await env.INV.put(K + 'order:' + id, JSON.stringify(o));
    return J({ order: o });
  }

  if (r === 'orders' && p[1] && M === 'DELETE') {
    if (me.role !== 'owner') return J({ error: 'Only the owner can delete orders.' }, 403);
    const id = p[1], o = await env.INV.get(K + 'order:' + id, 'json');
    if (!o) return J({ error: 'Order not found.' }, 404);
    await env.INV.delete(K + 'order:' + id);
    return J({ ok: true });
  }

  if (r === 'orders' && p[1] && p[2] === 'file' && M === 'GET') {
    const id = p[1], o = await env.INV.get(K + 'order:' + id, 'json');
    if (!o) return J({ error: 'Order not found.' }, 404);
    const { value, metadata } = await env.INV.getWithMetadata(K + 'ofile:' + id, 'arrayBuffer');
    if (!value) return J({ error: 'This order has no file.' }, 404);
    let ct = 'application/octet-stream';
    const mt = String((metadata && metadata.type) || '');
    if (/^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/i.test(mt)) ct = mt.toLowerCase();
    const fname = (String((metadata && metadata.name) || 'file').replace(/[^\w.\- ]/g, '_').slice(0, 80) || 'file');
    return new Response(value, { headers: { 'content-type': ct, 'content-disposition': 'attachment; filename="' + fname + '"', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
  }

  if (r === 'log' && M === 'GET') {
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 200, 1), 500);
    return J({ log: await listLog(env, limit) });
  }

  if (r === 'export.csv' && M === 'GET') {
    const items = await listItems(env);
    const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['Code', 'Name', 'Quantity', 'Low stock at', 'Notes', 'Updated'].map(cell).join(',')];
    for (const it of items) rows.push([it.code, it.name, it.qty, it.low, it.notes, it.updated].map(cell).join(','));
    return new Response('\uFEFF' + rows.join('\r\n') + '\r\n', { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="inventory.csv"', 'cache-control': 'no-store' } });
  }

  if (r === 'password' && M === 'POST') {
    const b = await body(), a = await env.INV.get(K + 'user:' + me.u, 'json');
    if (!a || !same(await pbk(String(b.current || '').slice(0, 200), ub64(a.salt)), a.hash)) return J({ error: 'Your current password is wrong.' }, 403);
    if (!okPw(b.next)) return J({ error: 'The new password needs at least 8 characters.' }, 400);
    await mkUser(env, me.u, b.next, a.role);
    return J({ ok: true });
  }

  if (r === 'users') {
    if (me.role !== 'owner') return J({ error: 'Only the owner can manage staff.' }, 403);
    if (M === 'GET') {
      const out = [];
      let cursor;
      do {
        const res = await env.INV.list({ prefix: K + 'user:', cursor });
        const vals = await Promise.all(res.keys.map((k) => env.INV.get(k.name, 'json')));
        for (const a of vals) if (a) out.push({ username: a.u, role: a.role });
        cursor = res.list_complete ? null : res.cursor;
      } while (cursor);
      out.sort((a, b) => (a.role === b.role ? a.username.localeCompare(b.username) : a.role === 'owner' ? -1 : 1));
      return J({ users: out });
    }
    if (M === 'POST') {
      const b = await body(), u = String(b.username || '').trim().toLowerCase();
      if (!UN.test(u) || !okPw(b.password)) return J({ error: 'Username: 3 to 30 letters or numbers. Password: at least 8 characters.' }, 400);
      if (await env.INV.get(K + 'user:' + u)) return J({ error: 'That username is taken.' }, 409);
      await mkUser(env, u, b.password, 'staff');
      return J({ ok: true });
    }
    if (M === 'DELETE') {
      const u = decodeURIComponent(p[1] || '').toLowerCase();
      const a = await env.INV.get(K + 'user:' + u, 'json');
      if (!a) return J({ error: 'No such user.' }, 404);
      if (a.role === 'owner') return J({ error: 'The owner account cannot be removed.' }, 400);
      await env.INV.delete(K + 'user:' + u);
      return J({ ok: true });
    }
  }

  const x = await extraApi({ req, env, p, r, M, me, J, rnd, body });
  if (x) return x;
  return J({ error: 'Not found' }, 404);
}
