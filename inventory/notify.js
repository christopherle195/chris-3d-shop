// Phone alerts: free Telegram messages, or SMS through Sent (sent.dm).
// Alerts can go to several chats and several phone numbers.
// Settings live in INV KV under inv:notify. Both Workers import this file.
const NKEY = 'inv:notify';
const MAX_RECIPIENTS = 20;

export function cleanPhone(v) {
  const raw = String(v || '').trim();
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (raw.charAt(0) !== '+' && digits.length === 10) digits = '1' + digits;
  const out = '+' + digits;
  if (!/^\+\d{8,15}$/.test(out)) throw new Error('Write your phone number with the country code. Example: +1 316 555 0100.');
  return out;
}

export function cleanPhones(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[\n,;]+/);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const raw = String(list[i] || '').trim();
    if (!raw) continue;
    let p;
    try { p = cleanPhone(raw); } catch (e) { throw new Error('Phone ' + (out.length + 1) + ': ' + e.message); }
    if (!out.includes(p)) out.push(p);
  }
  if (out.length > MAX_RECIPIENTS) throw new Error('You can add up to ' + MAX_RECIPIENTS + ' phone numbers.');
  return out;
}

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
  if (out.length > MAX_RECIPIENTS) throw new Error('You can add up to ' + MAX_RECIPIENTS + ' chat IDs.');
  return out;
}

export async function readNotify(env) {
  let raw = null;
  try { raw = await env.INV.get(NKEY, 'json'); } catch (e) {}
  raw = raw || {};
  const phones = Array.isArray(raw.phones) ? raw.phones.map(String) : (raw.phone ? [String(raw.phone)] : []);
  const tgChats = Array.isArray(raw.tgChats) ? raw.tgChats.map(String) : (raw.tgChat ? [String(raw.tgChat)] : []);
  return {
    phones,
    tgChats,
    enabled: raw.enabled !== false,
    orders: raw.orders !== false,
    items: raw.items !== false,
    labels: raw.labels !== false,
    key: String(raw.key || ''),
    template: String(raw.template || ''),
    tgToken: String(raw.tgToken || '')
  };
}

export async function publicNotify(env) {
  const s = await readNotify(env);
  const hasTelegram = !!(s.tgToken && s.tgChats.length);
  return {
    settings: { phones: s.phones, tgChats: s.tgChats, enabled: s.enabled, orders: s.orders, items: s.items, labels: s.labels, template: s.template },
    hasTelegram,
    hasTgToken: !!s.tgToken,
    hasKey: !!(s.key || env.SENT_API_KEY),
    fromEnv: !s.key && !!env.SENT_API_KEY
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

async function callSent(payload, key) {
  try {
    const res = await fetch('https://api.sent.dm/v3/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    let d = {};
    try { d = await res.json(); } catch (e) {}
    if (!res.ok || d.success === false) {
      return { ok: false, error: (d.error && d.error.message) || ('The text service returned an error (' + res.status + ').') };
    }
    const id = d.data && d.data.recipients && d.data.recipients[0] && d.data.recipients[0].message_id;
    return { ok: true, id: id || '' };
  } catch (e) {
    return { ok: false, error: 'Could not reach the text service. Check the internet and try again.' };
  }
}

export async function sendSms(env, text, phone, settings) {
  const s = settings || await readNotify(env);
  const key = s.key || env.SENT_API_KEY || '';
  const phones = phone ? (Array.isArray(phone) ? phone : [phone]) : (Array.isArray(s.phones) ? s.phones : []);
  if (!key) return { ok: false, error: 'Add your Sent API key in the Alerts tab first.' };
  if (!phones.length) return { ok: false, error: 'Add at least one phone number in the Alerts tab first.' };
  const msg = String(text || '').trim().slice(0, 300);
  if (!msg) return { ok: false, error: 'The text is empty.' };
  const template = s.template || env.SENT_TEMPLATE_ID || '';
  let sent = 0, firstErr = '';
  for (const to of phones) {
    const payload = { to: [to], channel: ['sms'] };
    if (template) payload.template = { id: template, parameters: { message: msg } };
    else payload.text = msg;
    const r = await callSent(payload, key);
    if (r.ok) sent++;
    else if (!firstErr) firstErr = r.error;
  }
  return { ok: sent > 0, sent, total: phones.length, error: sent === phones.length ? '' : (firstErr || 'Some phone numbers did not get the text.') };
}

// Pick the channel: free Telegram first, then paid SMS.
export async function sendAlert(env, text, settings) {
  const s = settings || await readNotify(env);
  if (s.tgToken && s.tgChats.length) return sendTelegram(env, text, s);
  if (s.key || env.SENT_API_KEY) return sendSms(env, text, '', s);
  return { ok: false, error: 'Add a free Telegram bot in the Alerts tab first.' };
}

// Send one alert if it is turned on. Never throws.
export async function notify(env, event, text) {
  try {
    if (!env.INV) return { ok: false, error: 'Storage is not ready.' };
    const s = await readNotify(env);
    const ready = !!(s.tgToken && s.tgChats.length) || !!(s.key || env.SENT_API_KEY);
    if (!ready) return { ok: false, error: 'Phone alerts are not set up.' };
    if (!s.enabled || !s[event]) return { ok: false, skipped: true, error: 'This alert is off.' };
    return await sendAlert(env, text, s);
  } catch (e) {
    return { ok: false, error: 'Could not send the alert.' };
  }
}
