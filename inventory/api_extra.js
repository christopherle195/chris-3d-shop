// Extra inventory API routes: filament spools, and order line cleaning.
import { notify } from './notify.js';
const K = 'inv:';

const filLow = (s) => s.grams <= 0 || (s.low > 0 && s.grams <= s.low);

async function filAlert(env, s, wasLow) {
  if (wasLow || !filLow(s)) return;
  const msg = s.grams <= 0
    ? 'Filament is empty: ' + s.name + ' (0 g left).'
    : 'Filament is low: ' + s.name + ' has ' + s.grams + ' g left' + (s.low > 0 ? ' (low at ' + s.low + ' g)' : '') + '.';
  await notify(env, 'filament', msg);
}

export function cleanLines(b) {
  if (!Array.isArray(b.lines)) return [];
  const out = [];
  for (const l of b.lines.slice(0, 30)) {
    if (!l) continue;
    const name = String(l.name || '').trim().slice(0, 120);
    if (!name) continue;
    const qty = Math.max(1, Math.min(999, Math.round(Number(l.qty) || 1)));
    let price = l.price === '' || l.price == null ? null : Number(l.price);
    if (price != null) {
      if (!Number.isFinite(price) || price < 0 || price > 1000000) price = null;
      else price = Math.round(price * 100) / 100;
    }
    out.push({ name, qty, price, itemId: String(l.itemId || '').slice(0, 40) });
  }
  return out;
}

function cleanFil(b) {
  const name = String(b.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Write the filament name.');
  const material = String(b.material || '').trim().slice(0, 30);
  const grams = Number(b.grams === '' || b.grams == null ? 0 : b.grams);
  if (!Number.isFinite(grams) || grams < 0 || grams > 100000) throw new Error('Grams left must be 0 or more.');
  const low = Math.max(0, Math.min(100000, Math.round(Number(b.low) || 0)));
  let cost = b.costPerKg === '' || b.costPerKg == null ? null : Number(b.costPerKg);
  if (cost != null && (!Number.isFinite(cost) || cost < 0 || cost > 100000)) cost = null;
  const notes = String(b.notes || '').trim().slice(0, 200);
  return { name, material, grams: Math.round(grams * 10) / 10, low, costPerKg: cost, notes };
}

export async function extraApi(c) {
  const { env, p, r, M, me, J, rnd, body } = c;
  if (r !== 'filament') return null;
  const key = K + 'fil:';
  const one = (id) => env.INV.get(key + id, 'json');
  if (!p[1] && M === 'GET') {
    const out = [];
    let cursor;
    do {
      const res = await env.INV.list({ prefix: key, cursor });
      const vals = await Promise.all(res.keys.map((k) => env.INV.get(k.name, 'json')));
      for (const v of vals) if (v) out.push(v);
      cursor = res.list_complete ? null : res.cursor;
    } while (cursor);
    out.sort((a, b) => a.name.localeCompare(b.name));
    return J({ filament: out });
  }
  if (!p[1] && M === 'POST') {
    const f = cleanFil(await body());
    const now = new Date().toISOString();
    const spool = { id: rnd(9), ...f, created: now, updated: now };
    await env.INV.put(key + spool.id, JSON.stringify(spool));
    await filAlert(env, spool, false);
    return J({ spool });
  }
  if (p[1] && !p[2] && M === 'PUT') {
    const old = await one(p[1]);
    if (!old) return J({ error: 'Filament not found.' }, 404);
    const f = cleanFil(await body());
    const spool = { ...old, ...f, updated: new Date().toISOString() };
    await env.INV.put(key + p[1], JSON.stringify(spool));
    await filAlert(env, spool, filLow(old));
    return J({ spool });
  }
  if (p[1] && !p[2] && M === 'DELETE') {
    if (me.role !== 'owner') return J({ error: 'Only the owner can delete filament.' }, 403);
    const old = await one(p[1]);
    if (!old) return J({ error: 'Filament not found.' }, 404);
    await env.INV.delete(key + p[1]);
    return J({ ok: true });
  }
  if (p[1] && p[2] === 'adjust' && M === 'POST') {
    const old = await one(p[1]);
    if (!old) return J({ error: 'Filament not found.' }, 404);
    const b = await body();
    const g = b.grams !== undefined ? Number(b.grams) : old.grams + Number(b.delta || 0);
    if (!Number.isFinite(g) || g < 0) return J({ error: 'Not enough filament left. This spool has ' + old.grams + ' g.' }, 400);
    const wasLow = filLow(old);
    old.grams = Math.round(g * 10) / 10;
    old.updated = new Date().toISOString();
    await env.INV.put(key + p[1], JSON.stringify(old));
    await filAlert(env, old, wasLow);
    return J({ spool: old });
  }
  return J({ error: 'Not found' }, 404);
}
