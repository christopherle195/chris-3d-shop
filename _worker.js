import { notify } from './inventory/notify.js';

const E = new TextEncoder();
const J = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } });
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rnd = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const same = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
const UN = /^[a-z0-9_.-]{3,30}$/;
const COOKIE = 'HttpOnly; Secure; SameSite=Strict; Path=/';

async function pbk(pw, salt) {
  const k = await crypto.subtle.importKey('raw', E.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, k, 256));
}
async function mk(env, u, pw, role) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await env.SHOP.put('admin:' + u, JSON.stringify({ u, role, salt: b64(salt), hash: await pbk(pw, salt) }));
}
async function who(req, env) {
  const m = /(?:^|;\s*)s=([\w-]+)/.exec(req.headers.get('cookie') || '');
  if (!m) return null;
  const u = await env.SHOP.get('sess:' + m[1]);
  if (!u) return null;
  const a = await env.SHOP.get('admin:' + u, 'json');
  return a ? { u: a.u, role: a.role, tok: m[1] } : null;
}
const noAdmins = async (env) => (await env.SHOP.list({ prefix: 'admin:', limit: 1 })).keys.length === 0;
const okPw = (p) => typeof p === 'string' && p.length >= 10 && p.length <= 200;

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

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (!env.SHOP) return J({ error: 'Storage is not set up yet' }, 500);
    try { return await api(req, env, url); } catch (e) { return J({ error: e.message || 'Error' }, 400); }
  },
};

async function api(req, env, url) {
  const p = url.pathname.slice(5).split('/'), r = p[0], M = req.method;
  if (M !== 'GET' && M !== 'HEAD' && r !== 'stripe') {
    const o = req.headers.get('origin');
    if ((o && new URL(o).host !== url.host) || req.headers.get('x-requested-with') !== 'shop') return J({ error: 'Blocked' }, 403);
  }
  const body = () => req.json();

  if (r === 'products' && M === 'GET') return J({ products: await env.SHOP.get('products', 'json') });
  if (r === 'img' && M === 'GET') {
    const { value, metadata } = await env.SHOP.getWithMetadata('img:' + p[1], 'arrayBuffer');
    if (!value) return new Response('Not found', { status: 404 });
    return new Response(value, { headers: { 'content-type': metadata.t, 'cache-control': 'public, max-age=86400' } });
  }
  if (r === 'status') return J({ needsSetup: await noAdmins(env) });

  if (r === 'order' && M === 'POST') {
    const b = await body();
    if (String(b.website || '').trim()) return J({ ok: true });
    const rl = 'orl:' + (req.headers.get('cf-connecting-ip') || 'x');
    const n = Number(await env.SHOP.get(rl)) || 0;
    if (n >= 8) return J({ error: 'Too many orders from this connection. Call us at (316) 396-0062.' }, 429);
    const name = String(b.name || '').trim().slice(0, 100);
    const contact = String(b.contact || '').trim().slice(0, 120);
    const item = String(b.item || '').trim().slice(0, 200);
    const details = String(b.details || '').trim().slice(0, 250);
    if (!name) throw new Error('Write your name.');
    if (!contact) throw new Error('Write your email or phone number.');
    if (!item) throw new Error('Write what you want made.');
    if (!env.INV) throw new Error('Orders are not set up yet. Call us at (316) 396-0062.');
    const now = new Date().toISOString();
    const id = rnd(9);
    const fileName = String(b.fileName || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 80);
    const fileType = String(b.fileType || 'application/octet-stream').trim().slice(0, 100);
    const fileData = String(b.fileData || '');
    let file = null;
    if (fileData) {
      if (!fileName) throw new Error('The attached file needs a name. Try again.');
      if (fileData.length > 14000000 || !/^[A-Za-z0-9+/=]+$/.test(fileData)) throw new Error('That file is too big (over 10 MB) or could not be read.');
      if (/^text\/html|^image\/svg/i.test(fileType)) throw new Error('Please send HTML or SVG files by email: christopherlemon13@gmail.com.');
      file = { name: fileName, type: fileType, size: Math.round(fileData.length * 3 / 4) };
    }
    let phone = String(b.phone || '').trim().slice(0, 40);
    const address = String(b.address || '').trim().slice(0, 200);
    if (!phone && /^[+()\-.\s\d]{7,40}$/.test(contact)) phone = contact.slice(0, 40);
    const notes = 'WEBSITE ORDER \u00b7 ' + contact + (details ? ' \u00b7 ' + details : '') + (file ? ' \u00b7 File: ' + file.name : '');
    const order = { id, customer: name, item, price: null, due: '', status: 'new', notes, phone, address, file, source: 'shop', created: now, updated: now };
    await env.INV.put('inv:order:' + id, JSON.stringify(order));
    if (file) await env.INV.put('inv:ofile:' + id, ub64(fileData), { metadata: file });
    await env.SHOP.put(rl, String(n + 1), { expirationTtl: 3600 });
    await notify(env, 'orders', 'New website order: ' + item + ' from ' + name + ' (' + (phone || contact) + ').');
    return J({ ok: true });
  }

  if (r === 'stripe' && M === 'POST') {
    const raw = await req.text();
    const secret = env.STRIPE_WEBHOOK_SECRET;
    if (!secret) return J({ error: 'Stripe is not set up yet' }, 500);
    const parts = {};
    for (const kv of (req.headers.get('stripe-signature') || '').split(',')) {
      const i = kv.indexOf('=');
      if (i > 0) parts[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
    }
    const t = Number(parts.t), v1 = parts.v1 || '';
    if (!t || !v1) return J({ error: 'Bad signature' }, 400);
    if (Math.abs(Date.now() / 1000 - t) > 300) return J({ error: 'Signature too old' }, 400);
    const key = await crypto.subtle.importKey('raw', E.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, E.encode(t + '.' + raw));
    const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (!same(hex, v1)) return J({ error: 'Bad signature' }, 400);
    let ev;
    try { ev = JSON.parse(raw); } catch (e) { return J({ error: 'Bad body' }, 400); }
    if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(ev.type)) return J({ received: true });
    const s = (ev.data && ev.data.object) || {};
    if (s.payment_status !== 'paid') return J({ received: true });
    if (!env.INV) return J({ error: 'Orders are not set up yet' }, 500);
    const seen = 'sev:' + (ev.id || '');
    if (!ev.id || await env.SHOP.get(seen)) return J({ received: true });
    const cd = s.customer_details || {};
    const name = String(cd.name || '').trim().slice(0, 100) || 'Stripe customer';
    const contact = String(cd.email || cd.phone || s.customer_email || '').trim().slice(0, 120);
    const sphone = String(cd.phone || '').trim().slice(0, 40);
    let itemName = 'Shop order (Stripe payment)';
    if (env.STRIPE_SECRET_KEY && s.id) {
      try {
        const res = await fetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(s.id) + '/line_items?limit=10', { headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY } });
        if (res.ok) {
          const d = await res.json();
          const names = (d.data || []).map((li) => {
            const q = li.quantity && li.quantity > 1 ? li.quantity + ' x ' : '';
            return q + String((li.price && li.price.product && li.price.product.name) || li.description || '').trim();
          }).filter(Boolean);
          if (names.length) itemName = names.join(', ').slice(0, 200);
        }
      } catch (e) {}
    }
    const amount = Number.isFinite(Number(s.amount_total)) ? Number(s.amount_total) / 100 : null;
    const now = new Date().toISOString();
    const id = rnd(9);
    const notes = 'WEBSITE PAYMENT \u00b7 PAID by Stripe' + (contact ? ' \u00b7 ' + contact : '') + (amount != null ? ' \u00b7 $' + amount.toFixed(2) + ' ' + String(s.currency || 'usd').toUpperCase() : '');
    const order = { id, customer: name, item: itemName, price: amount, due: '', status: 'new', notes, phone: sphone, address: '', source: 'stripe', created: now, updated: now };
    await env.INV.put('inv:order:' + id, JSON.stringify(order));
    await env.SHOP.put(seen, '1', { expirationTtl: 2592000 });
    await notify(env, 'orders', 'New paid website order: ' + itemName + ' from ' + name + (amount != null ? ' ($' + amount.toFixed(2) + ')' : '') + '.');
    return J({ received: true });
  }

  if (r === 'setup' && M === 'POST') {
    const b = await body();
    if (!(await noAdmins(env))) return J({ error: 'Already set up' }, 403);
    if (!env.SETUP_CODE || !same(String(b.code || ''), String(env.SETUP_CODE))) return J({ error: 'Wrong setup code' }, 403);
    const u = String(b.username || '').toLowerCase();
    if (!UN.test(u) || !okPw(b.password)) return J({ error: 'Username: 3 to 30 letters or numbers. Password: at least 10 characters.' }, 400);
    await mk(env, u, b.password, 'owner');
    return J({ ok: true });
  }

  if (r === 'login' && M === 'POST') {
    const fk = 'fail:' + (req.headers.get('cf-connecting-ip') || 'x');
    const n = Number(await env.SHOP.get(fk)) || 0;
    if (n >= 10) return J({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
    const b = await body(), u = String(b.username || '').toLowerCase();
    const a = UN.test(u) ? await env.SHOP.get('admin:' + u, 'json') : null;
    const h = await pbk(String(b.password || '').slice(0, 200), a ? ub64(a.salt) : new Uint8Array(16));
    if (!a || !same(h, a.hash)) {
      await env.SHOP.put(fk, String(n + 1), { expirationTtl: 900 });
      return J({ error: 'Wrong username or password' }, 401);
    }
    const t = rnd();
    await env.SHOP.put('sess:' + t, a.u, { expirationTtl: 604800 });
    return J({ ok: true, username: a.u, role: a.role }, 200, { 'set-cookie': `s=${t}; ${COOKIE}; Max-Age=604800` });
  }

  const me = await who(req, env);
  if (r === 'me') return me ? J({ username: me.u, role: me.role }) : J({ error: 'Not signed in' }, 401);
  if (r === 'logout' && M === 'POST') {
    if (me) await env.SHOP.delete('sess:' + me.tok);
    return J({ ok: true }, 200, { 'set-cookie': `s=; ${COOKIE}; Max-Age=0` });
  }
  if (!me) return J({ error: 'Not signed in' }, 401);

  if (r === 'products' && M === 'PUT') {
    const b = await body();
    await env.SHOP.put('products', JSON.stringify(clean(b.products)));
    return J({ ok: true });
  }
  if (r === 'img' && M === 'POST') {
    const b = await body(), d = String(b.data || '');
    const m = d.length < 1500000 && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(d);
    if (!m) throw new Error('Photo must be a JPEG, PNG or WebP under about 1 MB');
    const id = rnd(9);
    await env.SHOP.put('img:' + id, ub64(m[2]), { metadata: { t: m[1] } });
    return J({ url: '/api/img/' + id });
  }
  if (r === 'password' && M === 'POST') {
    const b = await body(), a = await env.SHOP.get('admin:' + me.u, 'json');
    if (!same(await pbk(String(b.current || '').slice(0, 200), ub64(a.salt)), a.hash)) return J({ error: 'Your current password is wrong' }, 403);
    if (!okPw(b.next)) return J({ error: 'The new password needs at least 10 characters' }, 400);
    await mk(env, me.u, b.next, a.role);
    return J({ ok: true });
  }
  if (r === 'admins') {
    if (me.role !== 'owner') return J({ error: 'Only the owner can manage admins' }, 403);
    if (M === 'GET') {
      const out = [];
      for (const k of (await env.SHOP.list({ prefix: 'admin:' })).keys) {
        const a = await env.SHOP.get(k.name, 'json');
        if (a) out.push({ username: a.u, role: a.role });
      }
      return J({ admins: out });
    }
    if (M === 'POST') {
      const b = await body(), u = String(b.username || '').toLowerCase();
      if (!UN.test(u) || !okPw(b.password)) return J({ error: 'Username: 3 to 30 letters or numbers. Password: at least 10 characters.' }, 400);
      if (await env.SHOP.get('admin:' + u)) return J({ error: 'That username is taken' }, 409);
      await mk(env, u, b.password, 'admin');
      return J({ ok: true });
    }
    if (M === 'DELETE') {
      const u = decodeURIComponent(p[1] || '');
      const a = await env.SHOP.get('admin:' + u, 'json');
      if (!a) return J({ error: 'No such admin' }, 404);
      if (a.role === 'owner') return J({ error: 'The owner cannot be removed' }, 400);
      await env.SHOP.delete('admin:' + u);
      return J({ ok: true });
    }
  }
  return J({ error: 'Not found' }, 404);
}
