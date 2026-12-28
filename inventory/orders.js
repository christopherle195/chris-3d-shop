(function () {
  'use strict';
  var A = window.App;
  var el = A.el;
  var esc = A.esc;
  var inited = false;
  var state = { orders: [], search: '', filter: 'open', editing: null };
  var NEXT = { new: 'printing', printing: 'done', done: 'picked' };
  var NEXT_LABEL = { new: 'Start printing', printing: 'Mark done', done: 'Mark picked up' };
  var STATUS_LABEL = { new: 'New', printing: 'Printing', done: 'Done', picked: 'Picked up' };

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function isOpen(o) { return o.status === 'new' || o.status === 'printing'; }

  function find(id) {
    for (var i = 0; i < state.orders.length; i++) if (state.orders[i].id === id) return state.orders[i];
    return null;
  }

  function badge() {
    var n = state.orders.filter(isOpen).length;
    var b = document.querySelector('.tabs button[data-tab="orders"]');
    if (b) b.textContent = 'Orders' + (n ? ' (' + n + ')' : '');
  }

  async function refresh() {
    try {
      var d = await A.api('GET', '/orders');
      state.orders = d.orders || [];
      render();
    } catch (err) { A.toast(err.message, true); }
  }

  function render() {
    badge();
    var q = state.search.trim().toLowerCase();
    var list = state.orders.filter(function (o) {
      if (state.filter === 'open' && !isOpen(o)) return false;
      if (state.filter !== 'open' && state.filter !== 'all' && o.status !== state.filter) return false;
      if (!q) return true;
      return (o.customer + ' ' + o.item + ' ' + (o.notes || '') + ' ' + (o.phone || '') + ' ' + (o.address || '')).toLowerCase().indexOf(q) >= 0;
    }).sort(function (a, b) {
      var ao = isOpen(a) ? 0 : 1, bo = isOpen(b) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      if (ao === 0) return (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31') || a.created.localeCompare(b.created);
      return (b.updated || '').localeCompare(a.updated || '');
    });
    var t = today();
    el('orderBody').innerHTML = list.map(function (o) {
      var late = isOpen(o) && o.due && o.due < t;
      var next = NEXT[o.status];
      var reach = [o.phone ? 'Phone: ' + o.phone : '', o.address ? 'Address: ' + o.address : ''].filter(Boolean).join(' \u00b7 ');
      return '<tr>' +
        '<td class="nm"><div>' + esc(o.customer) + '</div>' + (o.notes ? '<div class="note">' + esc(o.notes) + '</div>' : '') + (reach ? '<div class="note">' + esc(reach) + '</div>' : '') + (o.file && o.file.name ? '<div class="note"><a href="/api/orders/' + o.id + '/file" download style="color:var(--cyan)">Download ' + esc(o.file.name) + '</a></div>' : '') + '</td>' +
        '<td>' + esc(o.item) + '</td>' +
        '<td class="nowrap' + (late ? ' late' : '') + '">' + (o.due ? esc(o.due) : '\u2014') + (late ? ' <small>Late</small>' : '') + '</td>' +
        '<td class="nowrap">' + (o.price == null ? '\u2014' : '$' + Number(o.price).toFixed(2)) + '</td>' +
        '<td><span class="st st-' + o.status + '">' + STATUS_LABEL[o.status] + '</span></td>' +
        '<td><div class="acts">' + (next ? '<button type="button" class="btn sm" data-act="next" data-id="' + o.id + '">' + NEXT_LABEL[o.status] + '</button>' : '') + '<button type="button" class="btn sm" data-act="invoice" data-id="' + o.id + '">Invoice</button>' + '<button type="button" class="btn sm" data-act="edit" data-id="' + o.id + '">Edit</button></div></td>' +
        '</tr>';
    }).join('');
    var empty = state.orders.length === 0;
    el('orderEmpty').textContent = empty ? 'No orders yet. Click \u201cAdd order\u201d when a customer asks for a print.' : 'No orders match your search or filter.';
    el('orderEmpty').classList.toggle('hidden', list.length > 0);
    el('tab-orders').querySelector('.tablewrap').classList.toggle('hidden', list.length === 0);
  }

  function openDlg(id) {
    state.editing = id || null;
    var o = id ? find(id) : null;
    el('orderForm').reset();
    el('orderErr').textContent = '';
    el('orderTitle').textContent = o ? 'Edit order' : 'Add order';
    el('orderDel').classList.toggle('hidden', !o || !A.state.me || A.state.me.role !== 'owner');
    el('oCustomer').value = o ? o.customer : '';
    el('oItem').value = o ? o.item : '';
    el('oPrice').value = o && o.price != null ? o.price : '';
    el('oDue').value = o && o.due ? o.due : '';
    el('oStatus').value = o ? o.status : 'new';
    el('oNotes').value = o ? (o.notes || '') : '';
    el('oPhone').value = o ? (o.phone || '') : '';
    el('oAddress').value = o ? (o.address || '') : '';
    el('orderDlg').classList.remove('hidden');
    el('oCustomer').focus();
  }

  function closeDlg() {
    el('orderDlg').classList.add('hidden');
    state.editing = null;
    A.focusScan();
  }

  async function save(e) {
    e.preventDefault();
    var id = state.editing;
    var body = {
      customer: el('oCustomer').value,
      item: el('oItem').value,
      price: el('oPrice').value === '' ? null : Number(el('oPrice').value),
      due: el('oDue').value,
      status: el('oStatus').value,
      notes: el('oNotes').value,
      phone: el('oPhone').value.trim(),
      address: el('oAddress').value.trim()
    };
    el('orderErr').textContent = '';
    try {
      if (id) await A.api('PUT', '/orders/' + encodeURIComponent(id), body);
      else await A.api('POST', '/orders', body);
      closeDlg();
      await refresh();
      A.toast(id ? 'Order saved.' : 'Order added.');
    } catch (err) { el('orderErr').textContent = err.message; }
  }

  async function del() {
    var id = state.editing, o = find(id);
    if (!o) return;
    if (!confirm('Delete the order for ' + o.customer + '? This cannot be undone.')) return;
    el('orderErr').textContent = '';
    try {
      await A.api('DELETE', '/orders/' + encodeURIComponent(id));
      closeDlg();
      await refresh();
      A.toast('Order deleted.');
    } catch (err) { el('orderErr').textContent = err.message; }
  }

  async function advance(id) {
    var o = find(id);
    if (!o || !NEXT[o.status]) return;
    var ns = NEXT[o.status];
    try {
      await A.api('PUT', '/orders/' + encodeURIComponent(id), {
        customer: o.customer, item: o.item, price: o.price, due: o.due, notes: o.notes, phone: o.phone || '', address: o.address || '', status: ns
      });
      await refresh();
      A.toast(o.customer + ': ' + STATUS_LABEL[ns] + '.');
    } catch (err) { A.toast(err.message, true); }
  }

  function openInvoice(id) {
    var o = find(id);
    if (!o) return;
    var created = o.created ? new Date(o.created) : new Date();
    var dateStr = isNaN(created.getTime()) ? today() : created.toLocaleDateString();
    var tag = (o.created || today()).slice(0, 10).replace(/-/g, '');
    var invNo = 'INV-' + tag + '-' + String(o.id || '').slice(-4).toUpperCase();
    var price = o.price == null ? null : Number(o.price);
    var notes = String(o.notes || '');
    if (/^WEBSITE (ORDER|PAYMENT)/.test(notes)) notes = notes.replace(/^WEBSITE (ORDER|PAYMENT)\s*\u00b7\s*/, '').split(' \u00b7 ').join('\n');
    var logo = location.origin + '/logo.webp';
    var css = 'body{margin:0;background:#eef1f6;color:#111;font-family:Arial,Helvetica,sans-serif;line-height:1.5}' +
      '.page{max-width:720px;margin:18px auto;background:#fff;padding:34px 38px;border-radius:8px;box-shadow:0 2px 14px rgba(0,0,0,.08)}' +
      '.top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:3px solid #0a66ff;padding-bottom:16px}' +
      '.brand{display:flex;align-items:center;gap:12px}.brand img{width:64px;height:64px;border-radius:50%}.brand b{font-size:20px;display:block}' +
      '.brand small,.meta{color:#555;font-size:12px}.meta{text-align:right}' +
      'h1{font-size:26px;margin:22px 0 4px;letter-spacing:.04em}' +
      '.row{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:18px}' +
      '.box b{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#666;margin-bottom:2px}' +
      'table{width:100%;border-collapse:collapse;margin-top:22px}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid #dde3ee;vertical-align:top}' +
      'th{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#666}td.num,th.num{text-align:right;white-space:nowrap}' +
      '.total{display:flex;justify-content:flex-end;gap:26px;margin-top:14px;font-size:18px;font-weight:700}' +
      '.notes{margin-top:18px;padding:12px 14px;background:#f5f7fb;border-radius:6px;font-size:14px;white-space:pre-line}' +
      '.foot{margin-top:26px;color:#555;font-size:13px}' +
      '.pb{max-width:720px;margin:0 auto 18px;display:flex;justify-content:flex-end;gap:12px;padding:0 12px}' +
      '.pb button{background:#0a66ff;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-size:15px;font-weight:700;cursor:pointer}' +
      '.pb a{color:#0a66ff;margin-right:auto;align-self:center;font-size:14px;text-decoration:none}' +
      '@media print{body{background:#fff}.page{margin:0;box-shadow:none;max-width:none;padding:0}.pb{display:none}}';
    var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Invoice ' + esc(invNo) + '</title><style>' + css + '</style></head><body>' +
      '<div class="pb"><a href="javascript:window.close()">Close</a><button onclick="window.print()">Print or save as PDF</button></div>' +
      '<div class="page"><div class="top"><div class="brand"><img src="' + esc(logo) + '" alt=""><div><b>Chris\u2019s 3D Shop</b>' +
      '<small>Canton, Kansas<br>(316) 396-0062 \u00b7 christopherlemon13@gmail.com</small></div></div>' +
      '<div class="meta">Invoice<br><b>#' + esc(invNo) + '</b></div></div>' +
      '<h1>INVOICE</h1><div class="row">' +
      '<div class="box"><b>Bill to</b>' + esc(o.customer) + '</div>' +
      (o.phone ? '<div class="box"><b>Phone</b>' + esc(o.phone) + '</div>' : '') +
      (o.address ? '<div class="box"><b>Address</b><span style="white-space:pre-line">' + esc(o.address) + '</span></div>' : '') +
      '<div class="box"><b>Invoice date</b>' + esc(dateStr) + '</div>' +
      (o.due ? '<div class="box"><b>Due</b>' + esc(o.due) + '</div>' : '') +
      '</div><table><thead><tr><th>Item</th><th class="num">Price</th></tr></thead><tbody><tr>' +
      '<td>' + esc(o.item) + '</td><td class="num">' + (price == null ? 'To be quoted' : '$' + price.toFixed(2)) + '</td></tr></tbody></table>' +
      (notes ? '<div class="notes">' + esc(notes) + '</div>' : '') +
      '<div class="total"><span>Total</span><span>' + (price == null ? 'To be quoted' : '$' + price.toFixed(2)) + '</span></div>' +
      '<div class="foot">Thank you for your business! Pay at pickup, or use the payment link we send you. Questions? Call or text (316) 396-0062.</div>' +
      '</div></body></html>';
    var w = window.open('', '_blank');
    if (!w) { A.toast('Allow pop-ups to open the invoice.', true); return; }
    w.document.open();
    w.document.write(html);
    w.document.close();
  }

  function init() {
    if (inited) return;
    inited = true;
    if (!el('oPhone')) {
      var notesWrap = el('oNotes').parentNode;
      var l1 = document.createElement('label');
      l1.innerHTML = 'Phone (optional)<input id="oPhone" maxlength="40" inputmode="tel">';
      var l2 = document.createElement('label');
      l2.innerHTML = 'Address (optional)<textarea id="oAddress" rows="2" maxlength="200"></textarea>';
      notesWrap.parentNode.insertBefore(l1, notesWrap);
      notesWrap.parentNode.insertBefore(l2, notesWrap);
    }
    el('orderAdd').addEventListener('click', function () { openDlg(null); });
    el('orderBody').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b) return;
      var id = b.getAttribute('data-id');
      var act = b.getAttribute('data-act');
      if (act === 'next') advance(id);
      else if (act === 'invoice') openInvoice(id);
      else openDlg(id);
    });
    el('orderSearch').addEventListener('input', function () { state.search = el('orderSearch').value; render(); });
    el('orderFilter').addEventListener('change', function () { state.filter = el('orderFilter').value; render(); });
    el('orderForm').addEventListener('submit', save);
    el('orderClose').addEventListener('click', closeDlg);
    el('orderCancel').addEventListener('click', closeDlg);
    el('orderDel').addEventListener('click', del);
    el('orderDlg').addEventListener('click', function (e) { if (e.target === el('orderDlg')) closeDlg(); });
  }

  window.Orders = { init: init, refresh: refresh, shown: refresh };
})();
