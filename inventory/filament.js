// Filament spool stock: grams left per spool, low alerts, and use/restock.
(function () {
  'use strict';
  var A = window.App, el = A.el, esc = A.esc;
  var inited = false, spools = [], editing = null, adjId = null;

  function addTab() {
    var nav = document.querySelector('.tabs');
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('data-tab', 'filament'); b.textContent = 'Filament';
    nav.insertBefore(b, el('tabStaff'));
    var s = document.createElement('section');
    s.id = 'tab-filament'; s.className = 'hidden';
    s.innerHTML =
      '<div class="toolbar"><input id="filSearch" placeholder="Search filament by name or material" aria-label="Search filament">' +
      '<button type="button" class="btn primary" id="filAdd">Add filament</button></div>' +
      '<div id="filLow" class="lowbar hidden" aria-live="polite"></div>' +
      '<div class="tablewrap"><table><thead><tr><th>Filament</th><th>Material</th><th>Left (g)</th><th>Low at</th><th>Cost/kg</th><th></th></tr></thead><tbody id="filBody"></tbody></table></div>' +
      '<p id="filEmpty" class="empty hidden">No filament yet. Click \u201cAdd filament\u201d when you open a new spool.</p>';
    el('app').querySelector('.wrap').appendChild(s);
    var dlg = document.createElement('div');
    dlg.id = 'filDlg'; dlg.className = 'overlay hidden';
    dlg.innerHTML = '<form id="filForm" class="card"><button type="button" class="x" id="filClose" aria-label="Close">\u00d7</button><h2 id="filTitle">Add filament</h2>' +
      '<label>Name<input id="flName" maxlength="80" required placeholder="Example: Black PLA"></label>' +
      '<div class="two"><label>Material<select id="flMat"><option>PLA</option><option>PETG</option><option>ABS</option><option>ASA</option><option>TPU</option><option>Nylon</option><option>Other</option></select></label>' +
      '<label>Cost ($ per kg, optional)<input id="flCost" type="number" min="0" step="0.01" inputmode="decimal"></label></div>' +
      '<div class="two"><label>Grams left<input id="flGrams" type="number" min="0" step="0.1" inputmode="decimal" value="1000"></label>' +
      '<label>Low alert at (g)<input id="flLow" type="number" min="0" step="1" inputmode="numeric" value="150"></label></div>' +
      '<label>Notes (optional)<textarea id="flNotes" rows="2" maxlength="200"></textarea></label>' +
      '<p class="err" id="filErr"></p><div class="row end"><button type="button" class="btn danger hidden" id="filDel">Delete spool</button><span class="grow"></span>' +
      '<button type="button" class="btn" id="filCancel">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>';
    document.body.appendChild(dlg);
    var adj = document.createElement('div');
    adj.id = 'fadjDlg'; adj.className = 'overlay hidden';
    adj.innerHTML = '<div class="card"><button type="button" class="x" id="fadjClose" aria-label="Close">\u00d7</button><h2 id="fadjName"></h2>' +
      '<div class="qtybig" id="fadjQty">0</div><p class="muted" id="fadjMeta" style="text-align:center"></p>' +
      '<div class="row"><button type="button" class="btn big" data-d="-10">\u2212 10 g<small>used</small></button>' +
      '<button type="button" class="btn big" data-d="-50">\u2212 50 g<small>used</small></button>' +
      '<button type="button" class="btn big" data-d="-100">\u2212 100 g<small>used</small></button>' +
      '<button type="button" class="btn big" data-d="1000">+ 1 kg<small>new spool</small></button></div>' +
      '<div class="row setrow"><label class="grow">Set grams left to<input id="fadjSet" type="number" min="0" step="0.1" inputmode="decimal"></label>' +
      '<button type="button" class="btn" id="fadjSetBtn">Save</button></div><p class="err" id="fadjErr"></p></div>';
    document.body.appendChild(adj);
  }

  function find(id) {
    for (var i = 0; i < spools.length; i++) if (spools[i].id === id) return spools[i];
    return null;
  }

  async function refresh() {
    try {
      var d = await A.api('GET', '/filament');
      spools = d.filament || [];
      render();
    } catch (err) { A.toast(err.message, true); }
  }

  function render() {
    var q = el('filSearch').value.trim().toLowerCase();
    var list = spools.filter(function (s) { return !q || (s.name + ' ' + (s.material || '')).toLowerCase().indexOf(q) >= 0; });
    el('filBody').innerHTML = list.map(function (s) {
      var out = s.grams <= 0, low = !out && s.low > 0 && s.grams <= s.low;
      return '<tr><td class="nm"><div>' + esc(s.name) + '</div>' + (s.notes ? '<div class="note">' + esc(s.notes) + '</div>' : '') + '</td>' +
        '<td>' + esc(s.material || '\u2014') + '</td>' +
        '<td class="qty"><span class="pill' + (out ? ' out' : low ? ' low' : '') + '">' + s.grams + ' g</span>' + (out ? '<small>Empty</small>' : low ? '<small>Low</small>' : '') + '</td>' +
        '<td>' + (s.low > 0 ? s.low + ' g' : '\u2014') + '</td>' +
        '<td>' + (s.costPerKg != null ? '$' + Number(s.costPerKg).toFixed(2) : '\u2014') + '</td>' +
        '<td><div class="acts"><button type="button" class="btn sm" data-act="use" data-id="' + s.id + '">Use</button><button type="button" class="btn sm" data-act="edit" data-id="' + s.id + '">Edit</button></div></td></tr>';
    }).join('');
    var empty = spools.length === 0;
    el('filEmpty').classList.toggle('hidden', !empty);
    el('tab-filament').querySelector('.tablewrap').classList.toggle('hidden', empty);
    if (!empty && !list.length) el('filBody').innerHTML = '<tr><td colspan="6" class="empty">No filament matches your search.</td></tr>';
    var lows = spools.filter(function (s) { return s.grams <= 0 || (s.low > 0 && s.grams <= s.low); });
    var bar = el('filLow');
    if (!lows.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
    bar.innerHTML = '<strong>Filament low:</strong> ' + lows.map(function (s) {
      return '<button type="button" class="lowchip' + (s.grams <= 0 ? ' out' : '') + '" data-id="' + s.id + '">' + esc(s.name) + ' <b>' + s.grams + ' g</b></button>';
    }).join('');
    bar.classList.remove('hidden');
  }

  function openDlg(id) {
    editing = id || null;
    var s = id ? find(id) : null;
    el('filForm').reset();
    el('filErr').textContent = '';
    el('filTitle').textContent = s ? 'Edit filament' : 'Add filament';
    el('filDel').classList.toggle('hidden', !s || !A.state.me || A.state.me.role !== 'owner');
    el('flName').value = s ? s.name : '';
    el('flMat').value = s && s.material ? s.material : 'PLA';
    if (el('flMat').value !== (s && s.material ? s.material : 'PLA')) el('flMat').value = 'Other';
    el('flCost').value = s && s.costPerKg != null ? s.costPerKg : '';
    el('flGrams').value = s ? s.grams : 1000;
    el('flLow').value = s ? s.low : 150;
    el('flNotes').value = s ? (s.notes || '') : '';
    el('filDlg').classList.remove('hidden');
    el('flName').focus();
  }
  function closeDlg() { el('filDlg').classList.add('hidden'); editing = null; A.focusScan(); }

  async function save(e) {
    e.preventDefault();
    el('filErr').textContent = '';
    var body = {
      name: el('flName').value, material: el('flMat').value,
      grams: el('flGrams').value === '' ? 0 : Number(el('flGrams').value),
      low: el('flLow').value === '' ? 0 : Number(el('flLow').value),
      costPerKg: el('flCost').value === '' ? null : Number(el('flCost').value),
      notes: el('flNotes').value
    };
    try {
      if (editing) await A.api('PUT', '/filament/' + encodeURIComponent(editing), body);
      else await A.api('POST', '/filament', body);
      closeDlg(); await refresh();
      A.toast(editing ? 'Filament saved.' : 'Filament added.');
    } catch (err) { el('filErr').textContent = err.message; }
  }

  async function del() {
    var s = editing ? find(editing) : null;
    if (!s) return;
    if (!confirm('Delete \u201c' + s.name + '\u201d from filament stock? This cannot be undone.')) return;
    try {
      await A.api('DELETE', '/filament/' + encodeURIComponent(s.id));
      closeDlg(); await refresh();
      A.toast('Filament deleted.');
    } catch (err) { el('filErr').textContent = err.message; }
  }

  function openAdj(id) {
    var s = find(id);
    if (!s) return;
    adjId = id;
    el('fadjName').textContent = s.name;
    el('fadjQty').textContent = s.grams + ' g';
    el('fadjMeta').textContent = (s.material ? s.material + ' \u00b7 ' : '') + (s.low > 0 ? 'Low alert at ' + s.low + ' g' : '');
    el('fadjSet').value = s.grams;
    el('fadjErr').textContent = '';
    el('fadjDlg').classList.remove('hidden');
  }
  function closeAdj() { el('fadjDlg').classList.add('hidden'); adjId = null; A.focusScan(); }

  async function adjust(payload) {
    var id = adjId;
    if (!id) return;
    el('fadjErr').textContent = '';
    try {
      var d = await A.api('POST', '/filament/' + encodeURIComponent(id) + '/adjust', payload);
      for (var i = 0; i < spools.length; i++) if (spools[i].id === id) spools[i] = d.spool;
      render();
      el('fadjQty').textContent = d.spool.grams + ' g';
      el('fadjSet').value = d.spool.grams;
      A.toast('Filament left: ' + d.spool.grams + ' g.');
    } catch (err) { el('fadjErr').textContent = err.message; }
  }

  function show() { refresh(); }

  function init() {
    if (inited) return;
    inited = true;
    addTab();
    el('filAdd').addEventListener('click', function () { openDlg(null); });
    el('filSearch').addEventListener('input', render);
    el('filBody').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b) return;
      if (b.getAttribute('data-act') === 'use') openAdj(b.getAttribute('data-id'));
      else openDlg(b.getAttribute('data-id'));
    });
    el('filLow').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-id]');
      if (b) openAdj(b.getAttribute('data-id'));
    });
    el('filForm').addEventListener('submit', save);
    el('filClose').addEventListener('click', closeDlg);
    el('filCancel').addEventListener('click', closeDlg);
    el('filDel').addEventListener('click', del);
    el('filDlg').addEventListener('click', function (e) { if (e.target === el('filDlg')) closeDlg(); });
    el('fadjClose').addEventListener('click', closeAdj);
    el('fadjDlg').addEventListener('click', function (e) { if (e.target === el('fadjDlg')) closeAdj(); });
    el('fadjDlg').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-d]');
      if (b) adjust({ delta: Number(b.getAttribute('data-d')) });
    });
    el('fadjSetBtn').addEventListener('click', function () {
      var v = el('fadjSet').value, g = Number(v);
      if (v === '' || !isFinite(g) || g < 0) { el('fadjErr').textContent = 'Grams must be 0 or more.'; return; }
      adjust({ grams: g });
    });
    el('fadjSet').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); el('fadjSetBtn').click(); } });
    window.tabHooks = window.tabHooks || {};
    window.tabHooks.filament = show;
  }

  window.Filament = { init: init, refresh: refresh };
})();
