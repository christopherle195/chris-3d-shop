// Custom order form on the shop site. Sends the order to the inventory Orders tab.
(function () {
  var f = document.getElementById('orderForm');
  if (!f) return;
  var err = document.getElementById('ofErr'), ok = document.getElementById('ofOk'), btn = document.getElementById('ofSend');
  var fileEl = document.getElementById('ofFile');
  var MAX = 10 * 1024 * 1024;
  function readFile(file) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () {
        var s = String(r.result || '');
        var i = s.indexOf(',');
        res({ data: i >= 0 ? s.slice(i + 1) : '', type: file.type || 'application/octet-stream', name: file.name });
      };
      r.onerror = function () { rej(new Error('Could not read the file. Try again.')); };
      r.readAsDataURL(file);
    });
  }
  f.addEventListener('submit', async function (e) {
    e.preventDefault();
    err.textContent = '';
    ok.textContent = '';
    var file = fileEl && fileEl.files && fileEl.files[0];
    if (file && file.size > MAX) {
      err.textContent = 'That file is too big (over 10 MB). Send it by email instead: christopherlemon13@gmail.com.';
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Sending\u2026';
    try {
      var payload = {
        name: document.getElementById('ofName').value,
        contact: document.getElementById('ofContact').value,
        item: document.getElementById('ofItem').value,
        details: document.getElementById('ofNotes').value,
        phone: document.getElementById('ofPhone').value,
        address: document.getElementById('ofAddress').value,
        website: document.getElementById('ofSite').value
      };
      if (file) {
        var fd = await readFile(file);
        payload.fileName = fd.name;
        payload.fileType = fd.type;
        payload.fileData = fd.data;
      }
      var r = await fetch('/api/order', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'shop' },
        body: JSON.stringify(payload)
      });
      var d = {};
      try { d = await r.json(); } catch (e2) {}
      if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.');
      f.reset();
      ok.textContent = 'Order sent. We will reply within 1 business day.';
    } catch (ex) {
      err.textContent = ex.message || 'Cannot reach the server. Check your internet and try again.';
    }
    btn.disabled = false;
    btn.textContent = 'Send my order';
  });
})();
