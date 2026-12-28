// Custom order form on the shop site. Sends the order to the inventory Orders tab.
(function () {
  var f = document.getElementById('orderForm');
  if (!f) return;
  var err = document.getElementById('ofErr'), ok = document.getElementById('ofOk'), btn = document.getElementById('ofSend');
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    err.textContent = '';
    ok.textContent = '';
    btn.disabled = true;
    fetch('/api/order', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'shop' },
      body: JSON.stringify({
        name: document.getElementById('ofName').value,
        contact: document.getElementById('ofContact').value,
        item: document.getElementById('ofItem').value,
        details: document.getElementById('ofNotes').value,
        website: document.getElementById('ofSite').value
      })
    }).then(function (r) {
      return r.json().then(function (d) { return { ok: r.ok, d: d }; });
    }).then(function (x) {
      if (!x.ok) throw new Error((x.d && x.d.error) || 'Something went wrong. Try again.');
      f.reset();
      ok.textContent = 'Order sent. We will reply within 1 business day.';
    }).catch(function (ex) {
      err.textContent = ex.message || 'Cannot reach the server. Check your internet and try again.';
    }).then(function () { btn.disabled = false; });
  });
})();
