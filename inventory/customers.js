// Customers list built from past orders. Pick a customer to start a new order.
(function () {
  'use strict';
  var A = window.App, el = A.el, esc = A.esc;
  var inited = false;

  function addTab() {
    var nav = document.querySelector('.tabs');
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('data-tab', 'customers'); b.textContent = 'Customers';
    nav.insertBefore(b, el('tabStaff'));
    var s = document.createElement('section');
    s.id = 'tab-customers'; s.className = 'hidden';
    s.innerHTML = '<div class="toolbar"><input id="custSearch" placeholder="Search customers by name, phone or address" aria-label="Search customers"></div>' +
      '<div class="tablewrap"><table><thead><tr><th>Customer</th><th>Phone</th><th>Address</th><th>Orders</th><th>Paid</th><th>Last order</th><th></th></tr></thead><tbody id="custBody"></tbody></table></div>' +
      '<p id="custEmpty" class="empty hidden">No customers yet. They appear here after you add an order.</p>';
    el('app').querySelector('.wrap').appendChild(s);
  }

  function build(orders) {
    var map = {}, out = [];
    orders.slice().sort(function (a, b) { return (a.created || '').localeCompare(b.created || ''); }).forEach(function (o) {
      var key = String(o.customer || '').trim().toLowerCase();
      if (!key) return;
      var c = map[key];
      if (!c) { c = map[key] = { name: o.customer, phone: '', address: '', n: 0, paid: 0, last: '' }; out.push(c); }
      c.n++;
      if (o.phone) c.phone = o.phone;
      if (o.address) c.address = o.address;
      if (o.paid && o.price != null) c.paid += Number(o.price) || 0;
      var d = (o.created || '').slice(0, 10);
      if (d > c.last) c.last = d;
    });
    out.sort(function (a, b) { return b.last.localeCompare(a.last) || a.name.localeCompare(b.name); });
    return out;
  }

  var cache = [];
  function render() {
    var q = el('custSearch').value.trim().toLowerCase();
    var list = cache.filter(function (c) { return !q || (c.name + ' ' + c.phone + ' ' + c.address).toLowerCase().indexOf(q) >= 0; });
    el('custBody').innerHTML = list.map(function (c, i) {
      return '<tr><td class="nm">' + esc(c.name) + '</td>' +
        '<td>' + esc(c.phone || '\u2014') + '</td>' +
        '<td class="nm">' + esc(c.address || '\u2014') + '</td>' +
        '<td>' + c.n + '</td>' +
        '<td class="nowrap">$' + c.paid.toFixed(2) + '</td>' +
        '<td class="nowrap">' + esc(c.last || '\u2014') + '</td>' +
        '<td><div class="acts"><button type="button" class="btn sm" data-idx="' + i + '">New order</button></div></td></tr>';
    }).join('');
    var empty = cache.length === 0;
    el('custEmpty').classList.toggle('hidden', !empty);
    el('tab-customers').querySelector('.tablewrap').classList.toggle('hidden', empty);
    if (!empty && !list.length) el('custBody').innerHTML = '<tr><td colspan="7" class="empty">No customers match your search.</td></tr>';
  }

  async function shown() {
    try {
      var d = await A.api('GET', '/orders');
      cache = build(d.orders || []);
      render();
    } catch (err) { A.toast(err.message, true); }
  }

  function init() {
    if (inited) return;
    inited = true;
    addTab();
    el('custSearch').addEventListener('input', render);
    el('custBody').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-idx]');
      if (!b) return;
      var c = cache[Number(b.getAttribute('data-idx'))];
      if (c && window.Orders) window.Orders.newFor({ customer: c.name, phone: c.phone, address: c.address });
    });
    window.tabHooks = window.tabHooks || {};
    window.tabHooks.customers = shown;
  }

  window.Customers = { init: init };
})();
