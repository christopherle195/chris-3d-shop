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
      var pay = o.price == null ? '' : (o.paid ? ' <span class="st st-paid">Paid</span>' : ' <span class="st st-unpaid">Unpaid</span>');
      return '<tr>' +
        '<td class="nm"><div>' + esc(o.customer) + '</div>' + (o.notes ? '<div class="note">' + esc(o.notes) + '</div>' : '') + (reach ? '<div class="note">' + esc(reach) + '</div>' : '') + (o.file && o.file.name ? '<div class="note"><a href="/api/orders/' + o.id + '/file" download style="color:var(--cyan)">Download ' + esc(o.file.name) + '</a></div>' : '') + '</td>' +
        '<td>' + esc(o.item) + '</td>' +
        '<td class="nowrap' + (late ? ' late' : '') + '">' + (o.due ? esc(o.due) : '\u2014') + (late ? ' <small>Late</small>' : '') + '</td>' +
        '<td class="nowrap">' + (o.price == null ? '\u2014' : '$' + Number(o.price).toFixed(2)) + '</td>' +
        '<td class="nowrap"><span class="st st-' + o.status + '">' + STATUS_LABEL[o.status] + '</span>' + pay + '</td>' +
        '<td><div class="acts">' + (next ? '<button type="button" class="btn sm" data-act="next" data-id="' + o.id + '">' + NEXT_LABEL[o.status] + '</button>' : '') + '<button type="button" class="btn sm" data-act="invoice" data-id="' + o.id + '">Invoice</button>' + (!isOpen(o) ? '<button type="button" class="btn sm" data-act="copy" data-id="' + o.id + '">Reorder</button>' : '') + '<button type="button" class="btn sm" data-act="edit" data-id="' + o.id + '">Edit</button></div></td>' +
        '</tr>';
    }).join('');
    var empty = state.orders.length === 0;
    el('orderEmpty').textContent = empty ? 'No orders yet. Click \u201cAdd order\u201d when a customer asks for a print.' : 'No orders match your search or filter.';
    el('orderEmpty').classList.toggle('hidden', list.length > 0);
    el('tab-orders').querySelector('.tablewrap').classList.toggle('hidden', list.length === 0);
  }

  // ---- order dialog: item lines, paid fields, customer pick ----
  function addLine(l) {
    var d = document.createElement('div');
    d.className = 'oline';
    var opts = A.state.items.map(function (it) { return '<option value="' + it.id + '">' + esc(it.name) + '</option>'; }).join('');
    d.innerHTML = '<input class="ln" maxlength="120" placeholder="Item name" value="' + esc(l && l.name || '') + '" aria-label="Item name">' +
      '<input class="lq" type="number" min="1" step="1" value="' + (l && l.qty || 1) + '" aria-label="Quantity" title="Quantity">' +
      '<input class="lp" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$" value="' + (l && l.price != null ? l.price : '') + '" aria-label="Price each" title="Price each">' +
      '<select class="ls" aria-label="Take from stock"><option value="">No stock item</option>' + opts + '</select>' +
      '<button type="button" class="btn sm danger lr" aria-label="Remove item">\u00d7</button>';
    if (l && l.itemId) d.querySelector('.ls').value = l.itemId;
    el('oLines').appendChild(d);
  }

  function readLines() {
    var out = [];
    Array.prototype.forEach.call(el('oLines').querySelectorAll('.oline'), function (d) {
      var name = d.querySelector('.ln').value.trim();
      if (!name) return;
      var qty = Math.max(1, Math.floor(Number(d.querySelector('.lq').value) || 1));
      var pv = d.querySelector('.lp').value;
      out.push({ name: name, qty: qty, price: pv === '' ? null : Number(pv), itemId: d.querySelector('.ls').value });
    });
    return out;
  }

  function sumLines(lines) {
    if (!lines.length) return null;
    if (lines.every(function (l) { return l.price == null; })) return null;
    return Math.round(lines.reduce(function (s, l) { return s + (l.price || 0) * l.qty; }, 0) * 100) / 100;
  }

  function fillCustomers() {
    var list = el('oCustomerList');
    if (!list) return;
    var seen = {}, names = [];
    state.orders.forEach(function (o) {
      var k = String(o.customer || '').toLowerCase();
      if (k && !seen[k]) { seen[k] = 1; names.push(o.customer); }
    });
    list.innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
  }

  function openDlg(id) {
    state.editing = id || null;
    var o = id ? find(id) : null;
    el('orderForm').reset();
    el('orderErr').textContent = '';
    el('orderTitle').textContent = o ? 'Edit order' : 'Add order';
    el('orderDel').classList.toggle('hidden', !o || !A.state.me || A.state.me.role !== 'owner');
    fillCustomers();
    el('oCustomer').value = o ? o.customer : '';
    el('oDue').value = o && o.due ? o.due : '';
    el('oStatus').value = o ? o.status : 'new';
    el('oNotes').value = o ? (o.notes || '') : '';
    el('oPhone').value = o ? (o.phone || '') : '';
    el('oAddress').value = o ? (o.address || '') : '';
    el('oPaid').value = o && o.paid ? '1' : '';
    el('oPay').value = o && o.payMethod ? o.payMethod : '';
    el('oLines').innerHTML = '';
    if (o && o.lines && o.lines.length) o.lines.forEach(function (l) { addLine(l); });
    else if (o) addLine({ name: o.item, qty: 1, price: o.price });
    else addLine({});
    el('orderDlg').classList.remove('hidden');
    el('oCustomer').focus();
  }

  function closeDlg() {
    el('orderDlg').classList.add('hidden');
    state.editing = null;
    A.focusScan();
  }

  function newFor(data) {
    A.showTab('orders');
    openDlg(null);
    if (!data) return;
    el('oCustomer').value = data.customer || '';
    el('oPhone').value = data.phone || '';
    el('oAddress').value = data.address || '';
    if (data.notes) el('oNotes').value = data.notes;
    if (data.lines && data.lines.length) {
      el('oLines').innerHTML = '';
      data.lines.forEach(function (l) { addLine({ name: l.name, qty: l.qty, price: l.price }); });
    }
    el('oCustomer').focus();
  }

  function bodyOf(o, extra) {
    return Object.assign({
      customer: o.customer, item: o.item, price: o.price, due: o.due, notes: o.notes,
      phone: o.phone || '', address: o.address || '', lines: o.lines || [], status: o.status,
      paid: !!o.paid, payMethod: o.payMethod || '', paidAt: o.paidAt || '', stockDone: !!o.stockDone
    }, extra || {});
  }

  // Take linked stock items off the shelf. Puts back what it took if one fails.
  async function takeStock(lines, customer) {
    var took = [];
    try {
      for (var i = 0; i < lines.length; i++) {
        var l = lines[i];
        if (!l.itemId) continue;
        var it = A.findItem(l.itemId);
        if (!it) continue;
        await A.api('POST', '/items/' + encodeURIComponent(l.itemId) + '/adjust', { delta: -l.qty, reason: 'Order: ' + customer });
        took.push(l);
      }
    } catch (err) {
      for (var j = 0; j < took.length; j++) {
        try { await A.api('POST', '/items/' + encodeURIComponent(took[j].itemId) + '/adjust', { delta: took[j].qty, reason: 'Order undo' }); } catch (e2) {}
      }
      throw err;
    }
    if (took.length) await A.refreshItems();
    return took.length > 0;
  }

  async function save(e) {
    e.preventDefault();
    el('orderErr').textContent = '';
    var id = state.editing;
    var old = id ? find(id) : null;
    var lines = readLines();
    if (!lines.length) { el('orderErr').textContent = 'Add at least one item.'; return; }
    var status = el('oStatus').value;
    var paid = el('oPaid').value === '1';
    var body = {
      customer: el('oCustomer').value,
      item: lines.map(function (l) { return l.name + (l.qty > 1 ? ' x' + l.qty : ''); }).join(', '),
      price: sumLines(lines),
      due: el('oDue').value,
      status: status,
      notes: el('oNotes').value,
      phone: el('oPhone').value.trim(),
      address: el('oAddress').value.trim(),
      lines: lines,
      paid: paid,
      payMethod: paid ? el('oPay').value : '',
      paidAt: paid ? ((old && old.paid && old.paidAt) || new Date().toISOString()) : '',
      stockDone: old ? !!old.stockDone : false
    };
    if (!body.customer.trim()) { el('orderErr').textContent = 'Write the customer name.'; return; }
    try {
      var needStock = (status === 'done' || status === 'picked') && !body.stockDone;
      if (needStock) {
        var took = await takeStock(lines, body.customer);
        if (took) body.stockDone = true;
      }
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
      var extra = { status: ns };
      var lines = o.lines && o.lines.length ? o.lines : [{ name: o.item, qty: 1, itemId: '' }];
      if (ns === 'done' && !o.stockDone) {
        var took = await takeStock(lines, o.customer);
        if (took) extra.stockDone = true;
      }
      await A.api('PUT', '/orders/' + encodeURIComponent(id), bodyOf(o, extra));
      await refresh();
      A.toast(o.customer + ': ' + STATUS_LABEL[ns] + '.');
    } catch (err) { A.toast(err.message, true); }
  }

  async function markPaid(id) {
    var o = find(id);
    if (!o) return;
    await A.api('PUT', '/orders/' + encodeURIComponent(id), bodyOf(o, { paid: true, payMethod: o.payMethod || 'cash', paidAt: new Date().toISOString() }));
    await refresh();
    A.toast(o.customer + ': marked paid.');
  }

  function init() {
    if (inited) return;
    inited = true;
    el('oItem').parentNode.classList.add('hidden');
    el('oPrice').parentNode.classList.add('hidden');
    var priceRow = el('oPrice').closest('.two');
    var lw = document.createElement('div');
    lw.innerHTML = '<label style="margin-bottom:4px">Items in this order</label><div id="oLines"></div><div class="row"><button type="button" class="btn sm" id="oLineAdd">+ Add item</button><span class="hint" style="margin:0">Pick a stock item to take it off the shelf when the order is done.</span></div>';
    priceRow.parentNode.insertBefore(lw, priceRow);
    var dl = document.createElement('datalist');
    dl.id = 'oCustomerList';
    document.body.appendChild(dl);
    el('oCustomer').setAttribute('list', 'oCustomerList');
    var nw = el('oNotes').parentNode;
    var l1 = document.createElement('label');
    l1.innerHTML = 'Phone (optional)<input id="oPhone" maxlength="40" inputmode="tel">';
    var l2 = document.createElement('label');
    l2.innerHTML = 'Address (optional)<textarea id="oAddress" rows="2" maxlength="200"></textarea>';
    nw.parentNode.insertBefore(l1, nw);
    nw.parentNode.insertBefore(l2, nw);
    var pw = document.createElement('div');
    pw.className = 'two';
    pw.innerHTML = '<label>Paid<select id="oPaid"><option value="">Unpaid</option><option value="1">Paid</option></select></label><label>Paid by<select id="oPay"><option value="">\u2014</option><option value="cash">Cash</option><option value="card">Card</option><option value="stripe">Stripe</option><option value="other">Other</option></select></label>';
    nw.parentNode.insertBefore(pw, nw);
    el('oLineAdd').addEventListener('click', function () { addLine({}); el('oLines').lastChild.querySelector('.ln').focus(); });
    el('oLines').addEventListener('click', function (e) {
      var b = e.target.closest('.lr');
      if (b) b.parentNode.remove();
    });
    el('oCustomer').addEventListener('change', function () {
      var name = el('oCustomer').value.trim().toLowerCase(), hit = null;
      if (!name) return;
      state.orders.forEach(function (o) { if (String(o.customer || '').toLowerCase() === name) hit = o; });
      if (!hit) return;
      if (!el('oPhone').value.trim() && hit.phone) el('oPhone').value = hit.phone;
      if (!el('oAddress').value.trim() && hit.address) el('oAddress').value = hit.address;
    });
    el('orderAdd').addEventListener('click', function () { openDlg(null); });
    el('orderBody').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b) return;
      var id = b.getAttribute('data-id');
      var act = b.getAttribute('data-act');
      if (act === 'next') advance(id);
      else if (act === 'invoice') { var o = find(id); if (o && window.Invoice) window.Invoice.open(o); }
      else if (act === 'copy') {
        var c = find(id);
        if (c) newFor({ customer: c.customer, phone: c.phone, address: c.address, notes: c.notes, lines: c.lines && c.lines.length ? c.lines : [{ name: c.item, qty: 1, price: c.price }] });
      }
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

  window.Orders = { init: init, refresh: refresh, shown: refresh, markPaid: markPaid, newFor: newFor };
})();
