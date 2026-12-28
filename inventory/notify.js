// Text alerts: send SMS through Sent (sent.dm) to the owner phone.
// Settings live in INV KV under inv:notify. Both Workers import this file.
const NKEY = 'inv:notify';

export function cleanPhone(v) {
  const raw = String(v || '').trim();
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (raw.charAt(0) !== '+' && digits.length === 10) digits = '1' + digits;
  const out = '+' + digits;
  if (!/^\+\d{8,15}$/.test(out)) throw new Error('Write your phone number with the country code. Example: +1 316 555 0100.');
  return out;
}

export async function readNotify(env) {
  let raw = null;
  try { raw = await env.INV.get(NKEY, 'json'); } catch (e) {}
  raw = raw || {};
  return {
    phone: String(raw.phone || ''),
    enabled: raw.enabled !== false,
    orders: raw.orders !== false,
    items: raw.items !== false,
    labels: raw.labels !== false,
    key: String(raw.key || ''),
    template: String(raw.template || '')
  };
}

export async function publicNotify(env) {
  const s = await readNotify(env);
  return {
    settings: { phone: s.phone, enabled: s.enabled, orders: s.orders, items: s.items, labels: s.labels, template: s.template },
    hasKey: !!(s.key || env.SENT_API_KEY),
    fromEnv: !s.key && !!env.SENT_API_KEY
  };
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
  const to = phone || s.phone;
  if (!key) return { ok: false, error: 'Add your Sent API key in the Alerts tab first.' };
  if (!to) return { ok: false, error: 'Add your phone number in the Alerts tab first.' };
  const msg = String(text || '').trim().slice(0, 300);
  if (!msg) return { ok: false, error: 'The text is empty.' };
  const payload = { to: [to], channel: ['sms'] };
  const template = s.template || env.SENT_TEMPLATE_ID || '';
  if (template) payload.template = { id: template, parameters: { message: msg } };
  else payload.text = msg;
  return callSent(payload, key);
}

// Send one alert if it is turned on. Never throws.
export async function notify(env, event, text) {
  try {
    if (!env.INV) return { ok: false, error: 'Storage is not ready.' };
    const s = await readNotify(env);
    if (!s.key && !env.SENT_API_KEY) return { ok: false, error: 'Text alerts are not set up.' };
    if (!s.enabled || !s.phone || !s[event]) return { ok: false, skipped: true, error: 'This text alert is off.' };
    return await sendSms(env, text, s.phone, s);
  } catch (e) {
    return { ok: false, error: 'Could not send the text.' };
  }
}
