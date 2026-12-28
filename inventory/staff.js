(function () {
  'use strict';
  var A = window.App;
  var el = A.el;
  var esc = A.esc;
  var inited = false;

  async function loadLog() {
    try {
      var d = await A.api('GET', '/log?limit=200');
      var rows = d.log || [];
      el('logBody').innerHTML = rows.map(function (r) {
        var when = new Date(r.at).toLocaleString();
        var sign = r.delta > 0 ? '+' + r.delta : String(r.delta);
        var cls = r.delta > 0 ? 'up' : r.delta < 0 ? 'down' : '';
        return '<tr>' +
          '<td class="nowrap">' + esc(when) + '</td>' +
          '<td>' + esc(r.user) + '</td>' +
          '<td>' + esc(r.name) + ' <span class="muted mono">' + esc(r.code) + '</span></td>' +
          '<td class="' + cls + '">' + esc(sign) + '</td>' +
          '<td>' + r.qty + '</td>' +
          '<td>' + esc(r.reason) + '</td>' +
          '</tr>';
      }).join('');
      el('logEmpty').classList.toggle('hidden', rows.length > 0);
      el('tab-log').querySelector('.tablewrap').classList.toggle('hidden', rows.length === 0);
    } catch (err) { A.toast(err.message, true); }
  }

  async function loadUsers() {
    if (!A.state.me || A.state.me.role !== 'owner') return;
    try {
      var d = await A.api('GET', '/users');
      el('userBody').innerHTML = (d.users || []).map(function (u) {
        return '<tr>' +
          '<td>' + esc(u.username) + '</td>' +
          '<td>' + (u.role === 'owner' ? 'Owner' : 'Employee') + '</td>' +
          '<td class="acts">' + (u.role === 'owner' ? '' : '<button type="button" class="btn sm danger" data-user="' + esc(u.username) + '">Remove</button>') + '</td>' +
          '</tr>';
      }).join('');
    } catch (err) { A.toast(err.message, true); }
  }

  function init() {
    if (inited) return;
    inited = true;

    el('userForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      el('userErr').textContent = '';
      try {
        await A.api('POST', '/users', { username: el('uName').value, password: el('uPass').value });
        el('uName').value = '';
        el('uPass').value = '';
        A.toast('Employee login added.');
        await loadUsers();
      } catch (err) { el('userErr').textContent = err.message; }
    });

    el('userBody').addEventListener('click', async function (e) {
      var b = e.target.closest('button[data-user]');
      if (!b) return;
      var u = b.getAttribute('data-user');
      if (!confirm('Remove the login for ' + u + '?')) return;
      try {
        await A.api('DELETE', '/users/' + encodeURIComponent(u));
        A.toast('Login removed.');
        await loadUsers();
      } catch (err) { A.toast(err.message, true); }
    });

    el('logReload').addEventListener('click', loadLog);

    function closePw() { el('pwDlg').classList.add('hidden'); }
    el('pwOpen').addEventListener('click', function () {
      el('pwForm').reset();
      el('pwErr').textContent = '';
      el('pwDlg').classList.remove('hidden');
      el('pwCur').focus();
    });
    el('pwClose').addEventListener('click', closePw);
    el('pwCancel').addEventListener('click', closePw);
    el('pwDlg').addEventListener('click', function (e) { if (e.target === el('pwDlg')) closePw(); });
    el('pwForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      el('pwErr').textContent = '';
      try {
        await A.api('POST', '/password', { current: el('pwCur').value, next: el('pwNew').value });
        closePw();
        A.toast('Password changed.');
      } catch (err) { el('pwErr').textContent = err.message; }
    });
  }

  window.Staff = { init: init, loadLog: loadLog, loadUsers: loadUsers };
})();
