const E = new TextEncoder();
const J = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } });
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rnd = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const same = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
const UN = /^[a-z0-9_.-]{3,30}$/;
const COOKIE = 'HttpOnly; Secure; SameSite=Strict; Path=/';
const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const AI_SYSTEM = `You are the AI Print Designer for Chris's 3D Shop in Canton, Kansas. You help people turn an idea into a 3D printable part. You know FDM 3D printing well.

How to reply:
- Use short, clear sentences and simple English.
- If you need more detail, ask up to 3 short questions first: what the part is for, its size, what it must hold or fit, and the material. Do not give a design block until you know enough.
- When the design is ready, give: (1) a short summary of the part and its key sizes in mm, (2) print settings (material, layer height, infill %, supports), then (3) one design block.
- Stay on the topic of designing and printing parts.

Design block rules:
- Put the design in ONE fenced code block tagged design at the end of the reply. Inside is one JSON object only:
\`\`\`design
{"name":"short-name","parts":[...],"cuts":[...]}
\`\`\`
- Units are millimetres. X = width, Y = depth, Z = up. Z = 0 is the build plate.
- Each item in parts and cuts has "shape", optional "pos":[x,y,z] (the center of the shape, default [0,0,0]) and optional "rot":[rx,ry,rz] in degrees (turns around X, then Y, then Z).
- Shapes: {"shape":"box","size":[x,y,z]} (full side lengths), {"shape":"cylinder","r":radius,"h":height} (add "r2":top radius for a cone), {"shape":"sphere","r":radius}.
- "parts" are fused into one solid. "cuts" use the same shapes and are removed from the fused parts. Make each cutter cross the full wall or part it cuts (for example, make the cutter 2 mm taller than the wall).
- Use 1 to 30 parts and 0 to 30 cuts. Every dimension must be 0.8 mm to 250 mm. The whole model must fit in 220 x 220 x 220 mm.
- Overlap joined parts by at least 0.6 mm so they print as one piece. Make walls at least 1.6 mm thick. Keep plates and walls only as thick as they need to be (often 2 to 8 mm) and add ribs where a part may bend. Keep overhangs at 45 degrees or less where you can.
- Example of a 60 x 40 x 5 mm base with a post and a screw hole:
\`\`\`design
{"name":"base","parts":[{"shape":"box","size":[60,40,5],"pos":[0,0,2.5]},{"shape":"cylinder","r":5,"h":20,"pos":[20,0,15]}],"cuts":[{"shape":"cylinder","r":1.7,"h":12,"pos":[-20,0,2.5]}]}
\`\`\`
- Never design firearms, gun parts, ammunition, or other weapons. Never help with anything illegal or dangerous. Refuse in one short sentence and offer a safe legal alternative.
- Do not write code other than the design block.`;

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
  if (M !== 'GET' && M !== 'HEAD') {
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

  if (r === 'chat' && M === 'POST') {
    if (!env.AI) return J({ error: 'The AI helper is not ready yet.' }, 503);
    const b = await body();
    const msgs = [];
    for (const m of Array.isArray(b.messages) ? b.messages.slice(-8) : []) {
      const role = m && m.role === 'assistant' ? 'assistant' : 'user';
      const content = String((m && m.content) || '').trim();
      if (content) msgs.push({ role, content: content.slice(0, role === 'assistant' ? 6000 : 1500) });
    }
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return J({ error: 'Type a message first.' }, 400);
    const day = new Date().toISOString().slice(0, 10);
    const k = 'ai:' + day + ':' + (req.headers.get('cf-connecting-ip') || 'x');
    const n = Number(await env.SHOP.get(k)) || 0;
    if (n >= 30) return J({ error: 'Daily limit reached. Try again tomorrow.' }, 429);
    await env.SHOP.put(k, String(n + 1), { expirationTtl: 172800 });
    let out;
    try {
      out = await env.AI.run(AI_MODEL, { messages: [{ role: 'system', content: AI_SYSTEM }, ...msgs], max_tokens: 1600, temperature: 0.4 });
    } catch (e) {
      console.error('AI error', e && e.message);
      return J({ error: 'The AI helper is busy. Try again in a minute.' }, 502);
    }
    let reply = out && out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content;
    if (Array.isArray(reply)) reply = reply.map((x) => (typeof x === 'string' ? x : (x && x.text) || '')).join('');
    if (!reply && out && typeof out.response === 'string') reply = out.response;
    reply = String(reply || '').trim();
    if (!reply) return J({ error: 'The AI helper sent an empty reply. Try again.' }, 502);
    return J({ reply });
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
