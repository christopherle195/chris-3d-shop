// Phone alerts tab (owner only): free Telegram alerts, optional Sent texts, events and test message.
(function () {
  'use strict';
  var A = window.App, el = A.el;
  var inited = false, data = null;

  function addTab() {
    var nav = document.querySelector('.tabs');
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('data-tab', 'alerts'); b.textContent = 'Alerts';
    nav.insertBefore(b, el('tabStaff'));
    var s = document.createElement('section');
    s.id = 'tab-alerts'; s.className = 'hidden';
    s.innerHTML = '<div class="card"><h2>Phone alerts</h2>' +
      '<p class="muted">Get a message on your phone when a new website order comes in, when you add inventory, and when you make labels.</p>' +
      '<p class="hint" id="alStatus" style="margin-bottom:12px"></p>' +
      '<form id="alForm">' +
      '<h3 style="margin:0 0 4px">Free alerts with Telegram</h3>' +
      '<p class="hint">Telegram is a free chat app. A Telegram bot sends the alerts to your phone for free.</p>' +
      '<label style="margin-top:10px">Telegram bot token<input id="alTgToken" type="password" maxlength="200" autocomplete="off" spellcheck="false"></label>' +
      '<label>Telegram chat ID<input id="alTgChat" maxlength="30" autocomplete="off" spellcheck="false" placeholder="Example: 123456789"></label>' +
      '<details class="hint" style="margin-top:8px"><summary>How to get the bot token and chat ID</summary>' +
      '<ol style="margin:8px 0 0 18px;padding:0">' +
      '<li>Open Telegram and start a chat with <b>@BotFather</b>.</li>' +
      '<li>Send <b>/newbot</b> and follow the steps. BotFather gives you a token. Copy it.</li>' +
      '<li>Open your new bot in Telegram and tap <b>Start</b>.</li>' +
      '<li>Start a chat with <b>@userinfobot</b>. It shows your ID number. Copy it as the chat ID.</li>' +
      '<li>Paste the token and the chat ID here. Click <b>Save</b>, then <b>Send test message</b>.</li>' +
      '</ol></details>' +
      '<div class="row" style="margin-top:12px;gap:18px">' +
      '<label class="alchk"><input type="checkbox" id="alOn"> Alerts on</label>' +
      '<label class="alchk"><input type="checkbox" id="alOrders"> New website orders</label>' +
      '<label class="alchk"><input type="checkbox" id="alItems"> New inventory</label>' +
      '<label class="alchk"><input type="checkbox" id="alLabels"> Labels made</label></div>' +
      '<p class="err" id="alErr"></p>' +
      '<div class="row" style="margin-top:10px"><button class="btn primary" type="submit">Save</button>' +
      '<button class="btn" type="button" id="alTest">Send test message</button></div>' +
      '<details style="margin-top:18px"><summary><b>Paid option: SMS texts through Sent (sent.dm)</b></summary>' +
      '<p class="hint">Use this only if you want real SMS texts. Sent can charge money for texts. If Telegram is set up, alerts go to Telegram and not to Sent.</p>' +
      '<label style="margin-top:8px">Your phone number<input id="alPhone" type="tel" maxlength="30" placeholder="+1 316 555 0100" autocomplete="tel"></label>' +
      '<label style="margin-top:10px">Sent API key<input id="alKey" type="password" maxlength="500" autocomplete="off" spellcheck="false"></label>' +
      '<p class="hint">Sent is the text service. Make an account at sent.dm, then paste your API key here. The key is kept on the server and is not shown again.</p>' +
      '<label style="margin-top:8px">Sent template ID (optional)<input id="alTpl" maxlength="100" autocomplete="off" spellcheck="false"></label>' +
      '<p class="hint">Use this only if Sent gives you a template with a variable named message.</p></details>' +
      '</form></div>';
    el('app').querySelector('.wrap').appendChild(s);
  }

  function render() {
    if (!data) return;
    var s = data.settings || {};
    el('alTgChat').value = s.tgChat || '';
    el('alTgToken').value = '';
    el('alTgToken').placeholder = data.hasTgToken ? 'Token saved. Leave empty to keep it.' : 'Paste the token from BotFather';
    el('alPhone').value = s.phone || '';
    el('alOn').checked = s.enabled !== false;
    el('alOrders').checked = s.orders !== false;
    el('alItems').checked = s.items !== false;
    el('alLabels').checked = s.labels !== false;
    el('alKey').value = '';
    el('alKey').placeholder = data.hasKey ? 'Key saved. Leave empty to keep it.' : 'Paste your Sent API key';
    el('alTpl').value = s.template || '';
    var msg;
    if (data.hasTelegram) msg = 'On. Free alerts go to your Telegram chat' + (s.tgChat ? ' (' + s.tgChat + ')' : '') + '.';
    else if (s.tgChat && !data.hasTgToken) msg = 'Add your Telegram bot token.';
    else if (!data.hasTgToken) msg = 'Add a Telegram bot token and chat ID to turn on free alerts.';
    else msg = 'Add your Telegram chat ID.';
    if (data.hasTelegram && s.enabled === false) msg = 'Telegram is set up, but alerts are off.';
    if (!data.hasTelegram && data.hasKey) msg += ' Sent SMS is set up as a paid backup.';
    el('alStatus').textContent = msg;
  }

  async function load() {
    try {
      data = await A.api('GET', '/notify');
      render();
    } catch (err) { A.toast(err.message, true); }
  }

  function payload() {
    var p = {
      phone: el('alPhone').value.trim(),
      enabled: el('alOn').checked,
      orders: el('alOrders').checked,
      items: el('alItems').checked,
      labels: el('alLabels').checked,
      template: el('alTpl').value.trim(),
      tgChat: el('alTgChat').value.trim()
    };
    var t = el('alTgToken').value.trim();
    if (t) p.tgToken = t;
    var k = el('alKey').value.trim();
    if (k) p.key = k;
    return p;
  }

  async function save(e) {
    if (e) e.preventDefault();
    el('alErr').textContent = '';
    try {
      data = await A.api('PUT', '/notify', payload());
      render();
      return true;
    } catch (err) {
      el('alErr').textContent = err.message;
      return false;
    }
  }

  async function test() {
    if (!(await save())) return;
    el('alErr').textContent = '';
    el('alTest').disabled = true;
    try {
      await A.api('POST', '/notify/test', {});
      A.toast('Test message sent.');
    } catch (err) { el('alErr').textContent = err.message; }
    el('alTest').disabled = false;
  }

  function init() {
    if (inited) return;
    if (!A.state.me || A.state.me.role !== 'owner') return;
    inited = true;
    addTab();
    el('alForm').addEventListener('submit', async function (e) {
      if (await save(e)) A.toast('Alert settings saved.');
    });
    el('alTest').addEventListener('click', test);
    window.tabHooks = window.tabHooks || {};
    window.tabHooks.alerts = load;
  }

  window.Alerts = { init: init };
})();
