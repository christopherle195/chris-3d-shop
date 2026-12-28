// Import many items from a CSV file (Excel or Google Sheets export).
(function () {
  'use strict';
  var A = window.App, el = A.el;
  var inited = false;

  function parseCsv(text) {
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      if (q) {
        if (c === '"') { if (text.charAt(i + 1) === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text.charAt(i + 1) === '\n') i++;
        row.push(cur); cur = '';
        if (row.length > 1 || row[0].trim() !== '') rows.push(row);
        row = [];
      } else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  var HEAD = { code: 'code', name: 'name', qty: 'qty', quantity: 'qty', count: 'qty', stock: 'qty', low: 'low', 'low stock at': 'low', 'low at': 'low', notes: 'notes', note: 'notes', grams: 'grams', 'filament per print (g)': 'grams', hours: 'hours', 'print time per print (h)': 'hours', price: 'price', 'sell price ($ per print)': 'price' };

  function mapRows(rows) {
    if (!rows.length) return [];
    var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    var idx = {}, hasHead = false;
    head.forEach(function (h, i) { var k = HEAD[h]; if (k) { idx[k] = i; hasHead = true; } });
    var start = hasHead ? 1 : 0;
    if (!hasHead) idx = { name: 0, code: 1, qty: 2, low: 3, notes: 4, grams: 5, hours: 6, price: 7 };
    if (idx.name === undefined) {
      idx.name = 1; idx.code = 0; idx.qty = 2; idx.low = 3; idx.notes = 4;
    }
    var out = [];
    for (var r = start; r < rows.length; r++) {
      var row = rows[r];
      var get = function (k) { return idx[k] === undefined ? '' : String(row[idx[k]] == null ? '' : row[idx[k]]).trim(); };
      var name = get('name');
      if (!name) continue;
      var item = { name: name, code: get('code'), notes: get('notes') };
      ['qty', 'low', 'grams', 'hours', 'price'].forEach(function (k) {
        var v = get(k);
        if (v !== '') { var n = Number(String(v).replace(/[$,\s]/g, '')); if (isFinite(n)) item[k] = n; }
      });
      out.push(item);
    }
    return out;
  }

  async function runFile(file) {
    var text = await file.text();
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var items = mapRows(parseCsv(text));
    if (!items.length) { alert('No items found in this file. The first column with names must be called Name.'); return; }
    var added = 0, errs = [];
    for (var i = 0; i < items.length; i++) {
      try {
        await A.api('POST', '/items', Object.assign({}, items[i], { silent: true }));
        added++;
      } catch (err) { errs.push('Row ' + (i + 2) + ' (' + items[i].name + '): ' + err.message); }
    }
    if (added) { try { await A.api('POST', '/notify/import', { count: added }); } catch (e) {} }
    await A.refreshItems();
    if (window.Labels) window.Labels.itemsChanged();
    if (errs.length) alert('Added ' + added + ' items. ' + errs.length + ' failed:\n' + errs.slice(0, 20).join('\n'));
    else A.toast('Added ' + added + ' items.');
  }

  function init() {
    if (inited) return;
    inited = true;
    var tb = el('addBtn').parentNode;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn'; btn.textContent = 'Import CSV';
    btn.title = 'Add many items from a CSV or Excel file';
    tb.insertBefore(btn, el('addBtn').nextSibling);
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.csv,text/csv,.txt'; inp.className = 'hidden';
    document.body.appendChild(inp);
    btn.addEventListener('click', function () { inp.value = ''; inp.click(); });
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0];
      if (f) runFile(f).catch(function (e) { alert(e.message || 'Could not import this file.'); });
    });
    var hint = document.createElement('p');
    hint.className = 'hint';
    hint.style.margin = '0 0 12px';
    hint.textContent = 'CSV import: use a header row with Name, Code, Quantity, Low stock at, Notes, Grams, Hours, Price. Empty codes are made automatically.';
    el('tab-inv').insertBefore(hint, el('tab-inv').querySelector('.tablewrap'));
  }

  window.ImportCsv = { init: init, mapRows: mapRows, parseCsv: parseCsv };
})();
