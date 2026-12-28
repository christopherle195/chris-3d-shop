// Text alerts tab (owner only): phone number, Sent API key, events and test text.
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
    s.innerHTML = '<div class="card"><h2>Text alerts</h2>' +
      '<p class="muted">Get a text on your phone when a new website order comes in, when you add inventory, and when you make labels.</p>' +
      '<p class="hint" id="alStatus" style="margin-bottom:12px"></p>' +
      '<form id="alForm">' +
      '<label>Your phone number<input id="alPhone" type="tel" maxlength="30" placeholder="+1 316 555 0100" autocomplete="tel"></label>' +
      '<div class="row" style="margin-top:10px;gap:18px">' +
      '<label class="alchk"><input type="checkbox" id="alOn"> Texts on</label>' +
      '<label class="alchk"><input type="checkbox" id="alOrders"> New website orders</label>' +
      '<label class="alchk"><input type="checkbox" id="alItems"> New inventory</label>' +
      '<label class="alchk"><input type="checkbox" id="alLabels"> Labels made</label></div>' +
      '<label style="margin-top:12px">Sent API key<input id="alKey" type="password" maxlength="500" autocomplete="off" spellcheck="false"></label>' +
      '<p class="hint">Sent is the text service. Make an account at sent.dm, then paste your API key here. The key is kept on the server and is not shown again.</p>' +
      '<details class="hint" style="margin-top:8px"><summary>Advanced: Sent template ID (optional)</summary>' +
      '<label style="margin-top:8px">Template ID<input id="alTpl" maxlength="100" autocomplete="off" spellcheck="false"></label>' +
      '<p class="hint">Use this only if Sent gives you a template with a variable named message.</p></details>' +
      '<p class="err" id="alErr"></p>' +
      '<div class="row" style="margin-top:10px"><button class="btn primary" type="submit">Save</button>' +
      '<button class="btn" type="button" id="alTest">Send test text</button></div>' +
      '</form></div>';
    el('app').querySelector('.wrap').appendChild(s);
  }

  function render() {
    if (!data) return;
    var s = data.settings || {};
    el('alPhone').value = s.phone || '';
    el('alOn').checked = s.enabled !== false;
    el('alOrders').checked = s.orders !== false;
    el('alItems').checked = s.items !== false;
    el('alLabels').checked = s.labels !== false;
    el('alKey').value = '';
    el('alKey').placeholder = data.hasKey ? 'Key saved. Leave empty to keep it.' : 'Paste your Sent API key';
    el('alTpl').value = s.template || '';
    var msg;
    if (!data.hasKey) msg = 'Add your Sent API key to turn on texts.';
    else if (!s.phone) msg = 'Add your phone number.';
    else if (s.enabled === false) msg = 'Texts are off.';
    else msg = 'On. Texts go to ' + s.phone + '.';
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
      template: el('alTpl').value.trim()
    };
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
      A.toast('Test text sent.');
    } catch (err) { el('alErr').textContent = err.message; }
    el('alTest').disabled = false;
  }

  function init() {
    if (inited) return;
    if (!A.state.me || A.state.me.role !== 'owner') return;
    inited = true;
    addTab();
    el('alForm').addEventListener('submit', async function (e) {
      if (await save(e)) A.toast('Text alert settings saved.');
    });
    el('alTest').addEventListener('click', test);
    window.tabHooks = window.tabHooks || {};
    window.tabHooks.alerts = load;
  }

  window.Alerts = { init: init };
})();
