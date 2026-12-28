(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); };
  var state = { me: null, items: [], search: '', editing: null, adjId: null };
  var toastTimer;

  function toast(msg, bad) {
    var t = el('toast');
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast hidden'; }, 2600);
  }

  async function api(method, path, body) {
    var headers = { 'x-requested-with': 'inv' };
    var opts = { method: method, headers: headers, credentials: 'same-origin' };
    if (body !== undefined) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
    var res;
    try { res = await fetch('/api' + path, opts); }
    catch (e) { throw new Error('Cannot reach the server. Check your internet and try again.'); }
    var data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error((data && data.error) || 'Something went wrong. Try again.');
    return data || {};
  }

  function focusScan() {
    try { el('scanInput').focus(); } catch (e) {}
  }

  function findItem(id) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return state.items[i];
    return null;
  }

  function showAuth(needsSetup) {
    el('app').classList.add('hidden');
    el('auth').classList.remove('hidden');
    el('loginForm').classList.toggle('hidden', !!needsSetup);
    el('setupForm').classList.toggle('hidden', !needsSetup);
    el('authErr').textContent = '';
    if (needsSetup) {
      el('authHint').textContent = 'First time here. Enter the setup code, then make your owner account.';
      el('setupCode').focus();
    } else {
      el('authHint').textContent = 'Sign in to open the inventory.';
      el('loginUser').focus();
    }
  }

  async function enterApp(me) {
    state.me = me;
    el('auth').classList.add('hidden');
    el('app').classList.remove('hidden');
    el('whoName').textContent = me.username + (me.role === 'owner' ? ' (owner)' : '');
    el('tabStaff').classList.toggle('hidden', me.role !== 'owner');
    el('scanInput').value = '';
    focusScan();
    await refreshItems();
    if (window.Labels) window.Labels.init();
    if (window.Staff) window.Staff.init();
    if (window.Pricing) window.Pricing.init();
    if (window.Orders) { window.Orders.init(); await window.Orders.refresh(); }
    if (window.Filament) window.Filament.init();
    if (window.Customers) window.Customers.init();
    if (window.Reports) window.Reports.init();
    if (window.ImportCsv) window.ImportCsv.init();
    if (window.Alerts) window.Alerts.init();
  }

  async function refreshItems() {
    var d = await api('GET', '/items');
    state.items = d.items || [];
    renderItems();
    if (window.Labels) window.Labels.itemsChanged();
    if (window.Pricing) window.Pricing.itemsChanged();
  }

  function renderItems() {
    var q = state.search.trim().toLowerCase();
    var list = state.items.filter(function (it) {
      return !q || it.name.toLowerCase().indexOf(q) >= 0 || it.code.toLowerCase().indexOf(q) >= 0;
    });
    el('invBody').innerHTML = list.map(function (it) {
      var out = it.qty <= 0;
      var low = !out && it.low > 0 && it.qty <= it.low;
      return '<tr>' +
        '<td class="nm"><div>' + esc(it.name) + '</div>' + (it.notes ? '<div class="note">' + esc(it.notes) + '</div>' : '') + '</td>' +
        '<td class="code">' + esc(it.code) + '</td>' +
        '<td class="qty"><span class="pill' + (out ? ' out' : low ? ' low' : '') + '">' + it.qty + '</span>' + (out ? '<small>Out</small>' : low ? '<small>Low</small>' : '') + '</td>' +
        '<td>' + (it.low > 0 ? it.low : '\u2014') + '</td>' +
        '<td><div class="acts"><button type="button" class="btn sm" data-act="adj" data-id="' + it.id + '">Adjust</button><button type="button" class="btn sm" data-act="lbl" data-id="' + it.id + '">Label</button><button type="button" class="btn sm" data-act="edit" data-id="' + it.id + '">Edit</button></div></td>' +
        '</tr>';
    }).join('');
    var empty = state.items.length === 0;
    el('invEmpty').classList.toggle('hidden', !empty);
    el('tab-inv').querySelector('.tablewrap').classList.toggle('hidden', empty);
    if (!empty && list.length === 0) {
      el('invBody').innerHTML = '<tr><td colspan="5" class="empty">No items match your search.</td></tr>';
    }
    renderLowBar();
  }

  function renderLowBar() {
    var lows = state.items.filter(function (it) { return it.qty <= 0 || (it.low > 0 && it.qty <= it.low); });
    var bar = el('lowBar');
    if (!lows.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
    lows.sort(function (a, b) { return a.qty - b.qty; });
    bar.innerHTML = '<strong>Restock needed:</strong> ' + lows.map(function (it) {
      return '<button type="button" class="lowchip' + (it.qty <= 0 ? ' out' : '') + '" data-id="' + it.id + '">' + esc(it.name) + ' <b>' + it.qty + '</b></button>';
    }).join('');
    bar.classList.remove('hidden');
  }

  // ---- scan ----
  function handleScan(raw) {
    var code = String(raw || '').trim();
    if (!code) return;
    var it = null, i;
    for (i = 0; i < state.items.length; i++) if (state.items[i].code === code) { it = state.items[i]; break; }
    if (!it) for (i = 0; i < state.items.length; i++) if (state.items[i].code.toLowerCase() === code.toLowerCase()) { it = state.items[i]; break; }
    if (it) openAdjust(it.id);
    else openItemDlg(null, code);
  }

  // ---- item dialog ----
  function openItemDlg(id, prefillCode) {
    state.editing = id || null;
    var it = id ? findItem(id) : null;
    el('itemForm').reset();
    el('itemErr').textContent = '';
    el('itemTitle').textContent = it ? 'Edit item' : 'Add item';
    el('qtyWrap').classList.toggle('hidden', !!it);
    el('itemDel').classList.toggle('hidden', !it || state.me.role !== 'owner');
    el('fName').value = it ? it.name : '';
    el('fCode').value = it ? it.code : (prefillCode || '');
    el('fQty').value = 0;
    el('fLow').value = it ? it.low : 0;
    el('fNotes').value = it ? it.notes : '';
    el('fGrams').value = it && it.grams != null ? it.grams : '';
    el('fHours').value = it && it.hours != null ? it.hours : '';
    el('fPrice').value = it && it.price != null ? it.price : '';
    el('fCodeHint').textContent = it
      ? 'Change this only if you will print a new label. The old label will stop working.'
      : (prefillCode ? 'This code is not in your inventory yet. Give the item a name and save it.' : 'Leave empty to make a new code. Letters, numbers, dots, dashes or underscores. No spaces.');
    el('itemDlg').classList.remove('hidden');
    el('fName').focus();
  }

  function closeItemDlg() {
    el('itemDlg').classList.add('hidden');
    state.editing = null;
    focusScan();
  }

  async function saveItem(e) {
    e.preventDefault();
    var id = state.editing;
    var body = {
      name: el('fName').value,
      code: el('fCode').value.trim(),
      low: el('fLow').value === '' ? 0 : Number(el('fLow').value),
      notes: el('fNotes').value,
      grams: el('fGrams').value === '' ? null : Number(el('fGrams').value),
      hours: el('fHours').value === '' ? null : Number(el('fHours').value),
      price: el('fPrice').value === '' ? null : Number(el('fPrice').value)
    };
    el('itemErr').textContent = '';
    if (!id) body.qty = el('fQty').value === '' ? 0 : Number(el('fQty').value);
    try {
      if (id) await api('PUT', '/items/' + encodeURIComponent(id), body);
      else await api('POST', '/items', body);
      closeItemDlg();
      await refreshItems();
      toast(id ? 'Item saved.' : 'Item added.');
    } catch (err) { el('itemErr').textContent = err.message; }
  }

  async function deleteItem() {
    var id = state.editing;
    var it = findItem(id);
    if (!it) return;
    if (!confirm('Delete \u201c' + it.name + '\u201d from the inventory? This cannot be undone.')) return;
    el('itemErr').textContent = '';
    try {
      await api('DELETE', '/items/' + encodeURIComponent(id));
      closeItemDlg();
      await refreshItems();
      toast('Item deleted.');
    } catch (err) { el('itemErr').textContent = err.message; }
  }

  // ---- adjust dialog ----
  function openAdjust(id) {
    var it = findItem(id);
    if (!it) return;
    state.adjId = id;
    el('adjName').textContent = it.name;
    el('adjMeta').textContent = 'Code ' + it.code + (it.low > 0 ? ' \u00b7 Low stock at ' + it.low : '');
    el('adjQty').textContent = it.qty;
    el('adjSet').value = it.qty;
    el('adjErr').textContent = '';
    el('adjDlg').classList.remove('hidden');
    focusScan();
  }

  function closeAdjust() {
    el('adjDlg').classList.add('hidden');
    state.adjId = null;
    focusScan();
  }

  async function adjust(payload, okMsg) {
    var id = state.adjId;
    if (!id) return;
    el('adjErr').textContent = '';
    el('adjSetBtn').disabled = el('adjPlus').disabled = el('adjMinus').disabled = true;
    try {
      var d = await api('POST', '/items/' + encodeURIComponent(id) + '/adjust', payload);
      for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) state.items[i] = d.item;
      renderItems();
      if (window.Labels) window.Labels.itemsChanged();
      el('adjQty').textContent = d.item.qty;
      el('adjSet').value = d.item.qty;
      if (okMsg) toast(okMsg.replace('{qty}', d.item.qty));
    } catch (err) { el('adjErr').textContent = err.message; }
    el('adjSetBtn').disabled = el('adjPlus').disabled = el('adjMinus').disabled = false;
  }

  // ---- tabs ----
  function showTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button[data-tab]'), function (b) {
      var t = b.getAttribute('data-tab');
      var sec = el('tab-' + t);
      if (sec) sec.classList.toggle('hidden', t !== name);
      b.classList.toggle('on', t === name);
    });
    if (name === 'labels' && window.Labels) window.Labels.shown();
    if (name === 'log' && window.Staff) window.Staff.loadLog();
    if (name === 'staff' && window.Staff) window.Staff.loadUsers();
    if (window.tabHooks && window.tabHooks[name]) window.tabHooks[name]();
    focusScan();
  }

  // ---- events ----
  el('loginForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    el('authErr').textContent = '';
    try {
      var d = await api('POST', '/login', { username: el('loginUser').value, password: el('loginPass').value });
      el('loginPass').value = '';
      await enterApp({ username: d.username, role: d.role });
    } catch (err) { el('authErr').textContent = err.message; }
  });

  el('setupForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    el('authErr').textContent = '';
    try {
      var d = await api('POST', '/setup', { code: el('setupCode').value, username: el('setupUser').value, password: el('setupPass').value });
      el('setupCode').value = '';
      el('setupPass').value = '';
      await enterApp({ username: d.username, role: d.role });
      toast('Owner account is ready.');
    } catch (err) { el('authErr').textContent = err.message; }
  });

  el('logoutBtn').addEventListener('click', async function () {
    try { await api('POST', '/logout'); } catch (e) {}
    state.me = null;
    state.items = [];
    showAuth(false);
  });

  el('search').addEventListener('input', function () { state.search = el('search').value; renderItems(); });
  el('addBtn').addEventListener('click', function () { openItemDlg(null, ''); });

  el('invBody').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]');
    if (!b) return;
    var id = b.getAttribute('data-id');
    var act = b.getAttribute('data-act');
    if (act === 'adj') openAdjust(id);
    else if (act === 'edit') openItemDlg(id);
    else if (act === 'lbl' && window.Labels) window.Labels.add(id, 1);
  });

  el('lowBar').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-id]');
    if (b) openAdjust(b.getAttribute('data-id'));
  });

  el('itemForm').addEventListener('submit', saveItem);
  el('itemClose').addEventListener('click', closeItemDlg);
  el('itemCancel').addEventListener('click', closeItemDlg);
  el('itemDel').addEventListener('click', deleteItem);
  el('itemDlg').addEventListener('click', function (e) { if (e.target === el('itemDlg')) closeItemDlg(); });

  el('adjClose').addEventListener('click', closeAdjust);
  el('adjDlg').addEventListener('click', function (e) { if (e.target === el('adjDlg')) closeAdjust(); });
  el('adjPlus').addEventListener('click', function () { adjust({ delta: 1, reason: 'Restocked' }, '{qty} in stock.'); });
  el('adjMinus').addEventListener('click', function () { adjust({ delta: -1, reason: 'Used or sold' }, '{qty} in stock.'); });
  el('adjSetBtn').addEventListener('click', function () {
    var v = el('adjSet').value;
    var q = Number(v);
    if (v === '' || !Number.isInteger(q) || q < 0) { el('adjErr').textContent = 'Count must be a whole number, 0 or more.'; return; }
    adjust({ qty: q }, 'Count saved: {qty}.');
  });
  el('adjSet').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); el('adjSetBtn').click(); } });
  el('adjLabel').addEventListener('click', function () {
    var id = state.adjId;
    if (window.Labels && id) { closeAdjust(); window.Labels.add(id, 1); }
  });
  el('adjCopy').addEventListener('click', async function () {
    var it = state.adjId ? findItem(state.adjId) : null;
    if (!it) return;
    try {
      await navigator.clipboard.writeText(it.code);
      toast('Code copied: ' + it.code);
    } catch (e) {
      toast('Could not copy. The code is ' + it.code, true);
    }
  });

  document.querySelector('.tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tab]');
    if (b) showTab(b.getAttribute('data-tab'));
  });

  // Scan box: scanner types the code and presses Enter.
  el('scanInput').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    var v = el('scanInput').value;
    el('scanInput').value = '';
    handleScan(v);
    focusScan();
  });

  // Scanner keys that land on buttons or empty page areas.
  (function () {
    var buf = '', last = 0;
    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (el('auth').classList.contains('hidden') === false) return;
      var now = Date.now();
      if (now - last > 120) buf = '';
      last = now;
      if (e.key === 'Enter') {
        if (buf.length >= 3) { e.preventDefault(); handleScan(buf); }
        buf = '';
        return;
      }
      if (e.key.length === 1) {
        buf += e.key;
        if (buf.length > 60) buf = buf.slice(-60);
      }
    });
  })();

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!el('adjDlg').classList.contains('hidden')) closeAdjust();
    else if (!el('itemDlg').classList.contains('hidden')) closeItemDlg();
    else if (!el('pwDlg').classList.contains('hidden')) el('pwDlg').classList.add('hidden');
    else if (!el('orderDlg').classList.contains('hidden')) el('orderDlg').classList.add('hidden');
  });

  async function boot() {
    try {
      var s = await api('GET', '/status');
      if (s.needsSetup) { showAuth(true); return; }
      try {
        var m = await api('GET', '/me');
        await enterApp(m);
      } catch (e) { showAuth(false); }
    } catch (e) {
      el('authHint').textContent = 'The inventory is not ready yet. Try again in a moment.';
      el('auth').classList.remove('hidden');
      document.querySelectorAll('#auth form').forEach(function (f) { f.classList.add('hidden'); });
    }
  }

  window.App = {
    api: api, state: state, el: el, esc: esc, toast: toast,
    refreshItems: refreshItems, findItem: findItem, focusScan: focusScan, showTab: showTab
  };
  document.addEventListener('DOMContentLoaded', boot);
})();
