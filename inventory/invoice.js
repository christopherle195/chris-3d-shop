// Printable invoice for an order. Opens in a new window.
(function () {
  'use strict';
  var A = window.App, esc = A.esc;
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function money(v) { return '$' + Number(v).toFixed(2); }

  function open(o) {
    if (!o) return;
    var created = o.created ? new Date(o.created) : new Date();
    var dateStr = isNaN(created.getTime()) ? today() : created.toLocaleDateString();
    var tag = (o.created || today()).slice(0, 10).replace(/-/g, '');
    var invNo = 'INV-' + tag + '-' + String(o.id || '').slice(-4).toUpperCase();
    var lines = o.lines && o.lines.length ? o.lines : [{ name: o.item, qty: 1, price: o.price }];
    var total = o.price;
    if (total == null && lines.length && lines.every(function (l) { return l.price != null; })) {
      total = lines.reduce(function (s, l) { return s + l.price * (l.qty || 1); }, 0);
    }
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
    var paidStr = o.paid ? 'Paid' + (o.payMethod ? ' \u00b7 ' + o.payMethod.charAt(0).toUpperCase() + o.payMethod.slice(1) : '') + (o.paidAt ? ' \u00b7 ' + String(o.paidAt).slice(0, 10) : '') : (total != null ? 'Unpaid' : '');
    var rows = lines.map(function (l) {
      var amt = l.price == null ? '\u2014' : money(l.price * (l.qty || 1));
      return '<tr><td>' + esc(l.name) + '</td><td class="num">' + (l.qty || 1) + '</td><td class="num">' + (l.price == null ? '\u2014' : money(l.price)) + '</td><td class="num">' + amt + '</td></tr>';
    }).join('');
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
      (paidStr ? '<div class="box"><b>Payment</b>' + esc(paidStr) + '</div>' : '') +
      '</div><table><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      (notes ? '<div class="notes">' + esc(notes) + '</div>' : '') +
      '<div class="total"><span>Total</span><span>' + (total == null ? 'To be quoted' : money(total)) + '</span></div>' +
      '<div class="foot">Thank you for your business! Pay at pickup, or use the payment link we send you. Questions? Call or text (316) 396-0062.</div>' +
      '</div></body></html>';
    var w = window.open('', '_blank');
    if (!w) { A.toast('Allow pop-ups to open the invoice.', true); return; }
    w.document.open();
    w.document.write(html);
    w.document.close();
  }

  window.Invoice = { open: open };
})();
