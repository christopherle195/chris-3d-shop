// Simple sales report from orders: money by month, unpaid list, top items.
(function () {
  'use strict';
  var A = window.App, el = A.el, esc = A.esc;
  var inited = false, orders = [];

  function addTab() {
    var nav = document.querySelector('.tabs');
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('data-tab', 'reports'); b.textContent = 'Reports';
    nav.insertBefore(b, el('tabStaff'));
    var s = document.createElement('section');
    s.id = 'tab-reports'; s.className = 'hidden';
    s.innerHTML = '<div class="toolbar"><h2 style="margin:0;flex:1">Sales report</h2><button type="button" class="btn" id="repReload">Refresh</button></div>' +
      '<div class="pcgrid" id="repBox"></div>' +
      '<div class="card" style="margin-top:16px"><h2>Money by month</h2><div class="tablewrap"><table><thead><tr><th>Month</th><th>Orders</th><th>Paid orders</th><th>Money in</th><th>Billed</th></tr></thead><tbody id="repMonth"></tbody></table></div></div>' +
      '<div class="card"><h2>Unpaid orders</h2><div class="tablewrap" id="repUnpaidWrap"><table><thead><tr><th>Date</th><th>Customer</th><th>Item</th><th>Price</th><th></th></tr></thead><tbody id="repUnpaid"></tbody></table></div><p id="repUnpaidEmpty" class="empty hidden">No unpaid orders. All paid up.</p></div>' +
      '<div class="card"><h2>Top items</h2><div class="tablewrap" id="repTopWrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Money</th></tr></thead><tbody id="repTop"></tbody></table></div><p id="repTopEmpty" class="empty hidden">No items yet.</p></div>';
    el('app').querySelector('.wrap').appendChild(s);
  }

  function money(v) { return '$' + Number(v).toFixed(2); }
  function monthOf(d) { return String(d || '').slice(0, 7); }
  function monthName(k) {
    var p = k.split('-');
    var n = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return (n[Number(p[1]) - 1] || p[1]) + ' ' + p[0];
  }

  function render() {
    var now = new Date();
    var thisM = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    var lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    var lastM = lm.getFullYear() + '-' + String(lm.getMonth() + 1).padStart(2, '0');
    var paidThis = 0, paidLast = 0, unpaidSum = 0, unpaidCount = 0, billedAll = 0;
    var months = {}, unpaid = [], top = {};
    orders.forEach(function (o) {
      var price = o.price == null ? null : Number(o.price);
      var mk = monthOf(o.created);
      var m = months[mk] || (months[mk] = { n: 0, paidN: 0, paid: 0, billed: 0 });
      m.n++;
      if (price != null) { m.billed += price; billedAll += price; }
      if (o.paid) {
        var pm = monthOf(o.paidAt || o.created);
        var pmm = months[pm] || (months[pm] = { n: 0, paidN: 0, paid: 0, billed: 0 });
        pmm.paidN++;
        if (price != null) { pmm.paid += price; if (pm === thisM) paidThis += price; if (pm === lastM) paidLast += price; }
      } else if (price != null) {
        unpaid.push(o);
        unpaidSum += price; unpaidCount++;
      }
      var lines = o.lines && o.lines.length ? o.lines : [{ name: o.item, qty: 1, price: price }];
      lines.forEach(function (l) {
        var key = String(l.name || '').trim();
        if (!key) return;
        var t = top[key] || (top[key] = { qty: 0, sum: 0 });
        t.qty += l.qty || 1;
        t.sum += (l.price == null ? 0 : l.price) * (l.qty || 1);
      });
    });
    function box(k, v, hl) { return '<div class="pcbox' + (hl ? ' hl' : '') + '"><span>' + k + '</span><b>' + v + '</b></div>'; }
    el('repBox').innerHTML =
      box('Money in this month', money(paidThis), true) +
      box('Money in last month', money(paidLast)) +
      box('Paid, all time', money(orders.reduce(function (s, o) { return s + (o.paid && o.price != null ? Number(o.price) : 0); }, 0))) +
      box('Billed, all time', money(billedAll)) +
      box('Unpaid (' + unpaidCount + ')', money(unpaidSum));
    var mkeys = Object.keys(months).filter(function (k) { return /^\d{4}-\d{2}$/.test(k); }).sort().reverse().slice(0, 12);
    el('repMonth').innerHTML = mkeys.map(function (k) {
      var m = months[k];
      return '<tr><td class="nowrap">' + esc(monthName(k)) + '</td><td>' + m.n + '</td><td>' + m.paidN + '</td><td class="nowrap">' + money(m.paid) + '</td><td class="nowrap">' + money(m.billed) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="empty">No orders yet.</td></tr>';
    unpaid.sort(function (a, b) { return (a.created || '').localeCompare(b.created || ''); });
    el('repUnpaid').innerHTML = unpaid.map(function (o) {
      return '<tr><td class="nowrap">' + esc((o.created || '').slice(0, 10)) + '</td><td>' + esc(o.customer) + '</td><td>' + esc(o.item) + '</td>' +
        '<td class="nowrap">' + (o.price == null ? '\u2014' : money(o.price)) + '</td>' +
        '<td><div class="acts"><button type="button" class="btn sm" data-paid="' + o.id + '">Mark paid</button></div></td></tr>';
    }).join('');
    el('repUnpaidEmpty').classList.toggle('hidden', unpaid.length > 0);
    el('repUnpaidWrap').classList.toggle('hidden', unpaid.length === 0);
    var tlist = Object.keys(top).map(function (k) { return { name: k, qty: top[k].qty, sum: top[k].sum }; })
      .sort(function (a, b) { return b.sum - a.sum || b.qty - a.qty; }).slice(0, 12);
    el('repTop').innerHTML = tlist.map(function (t) {
      return '<tr><td>' + esc(t.name) + '</td><td>' + t.qty + '</td><td class="nowrap">' + money(t.sum) + '</td></tr>';
    }).join('');
    el('repTopEmpty').classList.toggle('hidden', tlist.length > 0);
    el('repTopWrap').classList.toggle('hidden', tlist.length === 0);
  }

  async function shown() {
    try {
      var d = await A.api('GET', '/orders');
      orders = d.orders || [];
      render();
    } catch (err) { A.toast(err.message, true); }
  }

  function init() {
    if (inited) return;
    inited = true;
    addTab();
    el('repReload').addEventListener('click', shown);
    el('repUnpaid').addEventListener('click', async function (e) {
      var b = e.target.closest('button[data-paid]');
      if (!b) return;
      var id = b.getAttribute('data-paid');
      if (!window.Orders) return;
      try {
        await window.Orders.markPaid(id);
        await shown();
      } catch (err) { A.toast(err.message, true); }
    });
    window.tabHooks = window.tabHooks || {};
    window.tabHooks.reports = shown;
  }

  window.Reports = { init: init };
})();
