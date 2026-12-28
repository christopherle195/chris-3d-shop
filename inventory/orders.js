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
      return (o.customer + ' ' + o.item + ' ' + (o.notes || '')).toLowerCase().indexOf(q) >= 0;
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
      return '<tr>' +
        '<td class="nm"><div>' + esc(o.customer) + '</div>' + (o.notes ? '<div class="note">' + esc(o.notes) + '</div>' : '') + '</td>' +
        '<td>' + esc(o.item) + '</td>' +
        '<td class="nowrap' + (late ? ' late' : '') + '">' + (o.due ? esc(o.due) : '\u2014') + (late ? ' <small>Late</small>' : '') + '</td>' +
        '<td class="nowrap">' + (o.price == null ? '\u2014' : '$' + Number(o.price).toFixed(2)) + '</td>' +
        '<td><span class="st st-' + o.status + '">' + STATUS_LABEL[o.status] + '</span></td>' +
        '<td><div class="acts">' + (next ? '<button type="button" class="btn sm" data-act="next" data-id="' + o.id + '">' + NEXT_LABEL[o.status] + '</button>' : '') + '<button type="button" class="btn sm" data-act="edit" data-id="' + o.id + '">Edit</button></div></td>' +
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
      notes: el('oNotes').value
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
        customer: o.customer, item: o.item, price: o.price, due: o.due, notes: o.notes, status: ns
      });
      await refresh();
      A.toast(o.customer + ': ' + STATUS_LABEL[ns] + '.');
    } catch (err) { A.toast(err.message, true); }
  }

  function init() {
    if (inited) return;
    inited = true;
    el('orderAdd').addEventListener('click', function () { openDlg(null); });
    el('orderBody').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b) return;
      var id = b.getAttribute('data-id');
      if (b.getAttribute('data-act') === 'next') advance(id);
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
