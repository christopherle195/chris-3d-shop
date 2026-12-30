// Phone alerts tab (owner only): free Telegram alerts to one or more chats, plus a message box.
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
      '<p class="muted">Get a message on your phone when a new website order comes in, when you add inventory, when you make labels, and when filament runs low.</p>' +
      '<p class="hint" id="alStatus" style="margin-bottom:12px"></p>' +
      '<form id="alForm">' +
      '<h3 style="margin:0 0 4px">Free alerts with Telegram</h3>' +
      '<p class="hint">Telegram is a free chat app. A Telegram bot sends the alerts to your phone for free. You can send alerts to more than one person.</p>' +
      '<label style="margin-top:10px">Telegram bot token<input id="alTgToken" type="password" maxlength="200" autocomplete="off" spellcheck="false"></label>' +
      '<label>Telegram chat IDs (one per line)<textarea id="alTgChats" rows="3" maxlength="1000" autocomplete="off" spellcheck="false" placeholder="Example:&#10;123456789&#10;987654321"></textarea></label>' +
      '<details class="hint" style="margin-top:8px"><summary>How to get the bot token and chat IDs</summary>' +
      '<ol style="margin:8px 0 0 18px;padding:0">' +
      '<li>Open Telegram and start a chat with <b>@BotFather</b>.</li>' +
      '<li>Send <b>/newbot</b> and follow the steps. BotFather gives you a token. Copy it.</li>' +
      '<li>Open your new bot in Telegram and tap <b>Start</b>.</li>' +
      '<li>Start a chat with <b>@userinfobot</b>. It shows your ID number. Copy it as a chat ID.</li>' +
      '<li>For each more person, ask them to open your bot, tap <b>Start</b>, then get their ID from <b>@userinfobot</b>. Put each ID on its own line.</li>' +
      '<li>Paste the token and the chat IDs here. Click <b>Save</b>, then <b>Send test message</b>.</li>' +
      '</ol></details>' +
      '<div class="row" style="margin-top:12px;gap:18px">' +
      '<label class="alchk"><input type="checkbox" id="alOn"> Alerts on</label>' +
      '<label class="alchk"><input type="checkbox" id="alOrders"> New website orders</label>' +
      '<label class="alchk"><input type="checkbox" id="alItems"> New inventory</label>' +
      '<label class="alchk"><input type="checkbox" id="alLabels"> Labels made</label>' +
      '<label class="alchk"><input type="checkbox" id="alFilament"> Filament low</label></div>' +
      '<p class="err" id="alErr"></p>' +
      '<div class="row" style="margin-top:10px"><button class="btn primary" type="submit">Save</button>' +
      '<button class="btn" type="button" id="alTest">Send test message</button></div>' +
      '</form>' +
      '<hr style="margin:18px 0;border:0;border-top:1px solid var(--line)">' +
      '<h3 style="margin:0 0 4px">Send a message now</h3>' +
      '<p class="hint">Send your own message to all Telegram chats that get alerts. Click Save first if you changed your settings.</p>' +
      '<label>Message<textarea id="alMsg" rows="2" maxlength="500" placeholder="Example: We are closed today."></textarea></label>' +
      '<p class="err" id="alMsgErr"></p>' +
      '<div class="row" style="margin-top:10px"><button class="btn" type="button" id="alSendMsg">Send message</button></div>' +
      '</div>';
    el('app').querySelector('.wrap').appendChild(s);
  }

  function render() {
    if (!data) return;
    var s = data.settings || {};
    var chats = Array.isArray(s.tgChats) ? s.tgChats : [];
    el('alTgChats').value = chats.join('\n');
    el('alTgToken').value = '';
    el('alTgToken').placeholder = data.hasTgToken ? 'Token saved. Leave empty to keep it.' : 'Paste the token from BotFather';
    el('alOn').checked = s.enabled !== false;
    el('alOrders').checked = s.orders !== false;
    el('alItems').checked = s.items !== false;
    el('alLabels').checked = s.labels !== false;
    el('alFilament').checked = s.filament !== false;
    var msg;
    if (data.hasTelegram) msg = 'On. Free alerts go to ' + chats.length + ' Telegram chat' + (chats.length === 1 ? '' : 's') + '.';
    else if (chats.length && !data.hasTgToken) msg = 'Add your Telegram bot token.';
    else if (!data.hasTgToken) msg = 'Add a Telegram bot token and chat IDs to turn on free alerts.';
    else msg = 'Add at least one Telegram chat ID.';
    if (data.hasTelegram && s.enabled === false) msg = 'Telegram is set up, but alerts are off.';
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
      enabled: el('alOn').checked,
      orders: el('alOrders').checked,
      items: el('alItems').checked,
      labels: el('alLabels').checked,
      filament: el('alFilament').checked,
      tgChats: el('alTgChats').value.trim()
    };
    var t = el('alTgToken').value.trim();
    if (t) p.tgToken = t;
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
      var r = await A.api('POST', '/notify/test', {});
      if (r && r.warning) A.toast('Message went to ' + r.sent + ' of ' + r.total + '. ' + r.warning, true);
      else A.toast('Test message sent.');
    } catch (err) { el('alErr').textContent = err.message; }
    el('alTest').disabled = false;
  }

  async function sendMsg() {
    if (!(await save())) return;
    el('alMsgErr').textContent = '';
    var text = el('alMsg').value.trim();
    if (!text) { el('alMsgErr').textContent = 'Write the message first.'; return; }
    el('alSendMsg').disabled = true;
    try {
      var r = await A.api('POST', '/notify/send', { text: text });
      if (r && r.warning) A.toast('Message went to ' + r.sent + ' of ' + r.total + '. ' + r.warning, true);
      else A.toast('Message sent.');
      el('alMsg').value = '';
    } catch (err) { el('alMsgErr').textContent = err.message; }
    el('alSendMsg').disabled = false;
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
    el('alSendMsg').addEventListener('click', sendMsg);
    window.tabHooks = window.tabHooks || {};
    window.tabHooks.alerts = load;
  }

  window.Alerts = { init: init };
})();
