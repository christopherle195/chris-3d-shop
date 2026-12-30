// Phone alerts: free Telegram messages to one or more chats.
// Settings live in INV KV under inv:notify. Both Workers import this file.
const NKEY = 'inv:notify';
const MAX_CHATS = 20;

export function cleanChat(v) {
  const raw = String(v || '').trim();
  if (!raw) return '';
  if (!/^-?\d{1,20}$/.test(raw)) throw new Error('A Telegram chat ID must be a number. Send a message to your bot, then ask @userinfobot for your ID.');
  return raw;
}

export function cleanChats(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[\n,;]+/);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const raw = String(list[i] || '').trim();
    if (!raw) continue;
    let c;
    try { c = cleanChat(raw); } catch (e) { throw new Error('Chat ID ' + (out.length + 1) + ': ' + e.message); }
    if (!out.includes(c)) out.push(c);
  }
  if (out.length > MAX_CHATS) throw new Error('You can add up to ' + MAX_CHATS + ' chat IDs.');
  return out;
}

export async function readNotify(env) {
  let raw = null;
  try { raw = await env.INV.get(NKEY, 'json'); } catch (e) {}
  raw = raw || {};
  const tgChats = Array.isArray(raw.tgChats) ? raw.tgChats.map(String) : (raw.tgChat ? [String(raw.tgChat)] : []);
  return {
    tgChats,
    enabled: raw.enabled !== false,
    orders: raw.orders !== false,
    items: raw.items !== false,
    labels: raw.labels !== false,
    filament: raw.filament !== false,
    tgToken: String(raw.tgToken || '')
  };
}

export async function publicNotify(env) {
  const s = await readNotify(env);
  return {
    settings: { tgChats: s.tgChats, enabled: s.enabled, orders: s.orders, items: s.items, labels: s.labels, filament: s.filament },
    hasTelegram: !!(s.tgToken && s.tgChats.length),
    hasTgToken: !!s.tgToken
  };
}

async function callTelegram(token, chatId, text) {
  try {
    const res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: String(text || '').slice(0, 4000), disable_web_page_preview: true })
    });
    let d = {};
    try { d = await res.json(); } catch (e) {}
    if (!res.ok || d.ok === false) {
      const desc = String(d.description || '');
      if (/chat not found/i.test(desc)) return { ok: false, error: 'Telegram could not find chat ' + chatId + '. Open your bot in Telegram, tap Start, and check the chat ID.' };
      if (/unauthorized/i.test(desc)) return { ok: false, error: 'The Telegram bot token is wrong. Copy the full token from @BotFather again.' };
      return { ok: false, error: desc || ('Telegram returned an error (' + res.status + ').') };
    }
    return { ok: true, id: String((d.result && d.result.message_id) || '') };
  } catch (e) {
    return { ok: false, error: 'Could not reach Telegram. Check the internet and try again.' };
  }
}

export async function sendTelegram(env, text, settings) {
  const s = settings || await readNotify(env);
  const token = s.tgToken;
  const chats = Array.isArray(s.tgChats) ? s.tgChats : [];
  if (!token) return { ok: false, error: 'Add your Telegram bot token in the Alerts tab first.' };
  if (!chats.length) return { ok: false, error: 'Add at least one Telegram chat ID in the Alerts tab first.' };
  const msg = String(text || '').trim();
  if (!msg) return { ok: false, error: 'The alert message is empty.' };
  let sent = 0, firstErr = '';
  for (const chat of chats) {
    const r = await callTelegram(token, chat, msg);
    if (r.ok) sent++;
    else if (!firstErr) firstErr = r.error;
  }
  return { ok: sent > 0, sent, total: chats.length, error: sent === chats.length ? '' : (firstErr || 'Some chats did not get the message.') };
}

export async function sendAlert(env, text, settings) {
  const s = settings || await readNotify(env);
  if (s.tgToken && s.tgChats.length) return sendTelegram(env, text, s);
  return { ok: false, error: 'Add a free Telegram bot in the Alerts tab first.' };
}

// Send one alert if it is turned on. Never throws.
export async function notify(env, event, text) {
  try {
    if (!env.INV) return { ok: false, error: 'Storage is not ready.' };
    const s = await readNotify(env);
    if (!(s.tgToken && s.tgChats.length)) return { ok: false, error: 'Phone alerts are not set up.' };
    if (!s.enabled || !s[event]) return { ok: false, skipped: true, error: 'This alert is off.' };
    return await sendAlert(env, text, s);
  } catch (e) {
    return { ok: false, error: 'Could not send the alert.' };
  }
}
