(function () {
  if (window.openAdmin) return;
  var CSS = '#adm{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.78);overflow:auto;padding:max(16px,env(safe-area-inset-top)) 14px 40px}#adm .box{max-width:760px;margin:0 auto;background:#0f1623;border:1px solid #1d2a40;border-radius:20px;padding:22px;color:#f1f5fb}#adm h3{font-size:1.4rem;margin:0 0 6px}#adm label{display:block;margin:12px 0 4px;color:#98a7bf;font-size:.9rem}#adm input[type=text],#adm input[type=password],#adm input[type=number],#adm textarea{width:100%;padding:11px 12px;border-radius:10px;border:1px solid #1d2a40;background:#07090f;color:#f1f5fb;font:inherit}#adm .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:14px}#adm .card{border:1px solid #1d2a40;border-radius:14px;padding:14px;margin-top:14px}#adm button{cursor:pointer;font:inherit;font-weight:600;border-radius:10px;padding:10px 16px;border:1.5px solid #1d2a40;background:transparent;color:#f1f5fb}#adm button.pri{background:linear-gradient(135deg,#3b8cff,#27d3ff);color:#04101f;border:0}#adm .err{color:#ff8a8a;margin-top:10px}#adm .ok{color:#7be3a3;margin-top:10px}#adm .muted{color:#98a7bf}#adm img{max-width:120px;border-radius:10px;display:block;margin-top:8px}#adm .tabs{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}#adm .tabs button.on{border-color:#27d3ff}';
  function h(t, a) {
    var e = document.createElement(t);
    for (var k in (a || {})) { if (k === 'class') e.className = a[k]; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), a[k]); else e.setAttribute(k, a[k]); }
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
    return e;
  }
  function F(l, t, v) {
    var i = t === 'area' ? h('textarea', { rows: 3 }) : h('input', { type: t });
    if (t === 'checkbox') i.checked = !!v; else i.value = v == null ? '' : v;
    return { i: i, w: t === 'checkbox' ? h('label', {}, i, ' ' + l) : h('div', {}, h('label', {}, l), i) };
  }
  function api(m, path, b) {
    return fetch('/api/' + path, { method: m, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'shop' }, body: b ? JSON.stringify(b) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'Something went wrong'); return d; }); });
  }
  function pic(file, cb) {
    var r = new FileReader();
    r.onload = function () {
      var im = new Image();
      im.onload = function () {
        var s = Math.min(1, 900 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
        cv.width = Math.round(im.width * s); cv.height = Math.round(im.height * s);
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        cb(cv.toDataURL('image/jpeg', 0.82));
      };
      im.onerror = function () { cb(null); };
      im.src = r.result;
    };
    r.readAsDataURL(file);
  }
  var ov, box, me;
  function msg(el, text, bad) { el.textContent = text; el.className = bad ? 'err' : 'ok'; }
  function show() { box.textContent = ''; for (var i = 0; i < arguments.length; i++) { if (arguments[i] != null && arguments[i] !== false) box.appendChild(arguments[i]); } }
  function close() { if (ov) { ov.remove(); ov = null; document.body.style.overflow = ''; } }

  function authScreen(setup) {
    var u = F('Username', 'text'), p = F('Password (at least 10 characters)', 'password'), c = setup ? F('Setup code', 'password') : null, m = h('div');
    function go() {
      var path = setup ? 'setup' : 'login', body = { username: u.i.value, password: p.i.value };
      if (setup) body.code = c.i.value;
      api('POST', path, body).then(function () { if (setup) { return api('POST', 'login', { username: u.i.value, password: p.i.value }); } }).then(function () { dash(); }).catch(function (e) { msg(m, e.message, 1); });
    }
    show(h('h3', {}, setup ? 'First-time setup' : 'Admin login'), h('p', { class: 'muted' }, setup ? 'Create the owner account. Use the setup code shown when the server started (also saved in data/setup-code.txt on the server).' : 'Sign in to manage your shop.'),
      setup ? c.w : null, u.w, p.w, m, h('div', { class: 'row' }, h('button', { class: 'pri', onclick: go }, setup ? 'Create owner account' : 'Log in'), h('button', { onclick: close }, 'Close')));
  }

  function dash(tab) {
    api('GET', 'me').then(function (d) { me = d; draw(tab || 'products'); }).catch(function () { api('GET', 'status').then(function (s) { authScreen(s.needsSetup); }).catch(function (e) { show(h('p', { class: 'err' }, e.message), h('button', { onclick: close }, 'Close')); }); });
  }
  function draw(tab) {
    var tabs = h('div', { class: 'tabs' });
    [['products', 'Products'], ['admins', 'Admins'], ['password', 'My password']].forEach(function (t) {
      if (t[0] === 'admins' && me.role !== 'owner') return;
      tabs.appendChild(h('button', { class: tab === t[0] ? 'on' : '', onclick: function () { draw(t[0]); } }, t[1]));
    });
    var body = h('div');
    show(h('h3', {}, 'Shop admin'), h('p', { class: 'muted' }, 'Signed in as ' + me.username + ' (' + me.role + ')'),
      h('div', { class: 'row' }, h('button', { onclick: function () { api('POST', 'logout').then(function () { me = null; authScreen(false); }); } }, 'Log out'), h('button', { onclick: close }, 'Close')), tabs, body);
    if (tab === 'products') prodTab(body); else if (tab === 'admins') adminTab(body); else pwTab(body);
  }

  function prodTab(w) {
    var list = h('div'), cards = [], m = h('div');
    function add(p) {
      var f = { name: F('Name', 'text', p.name), price: F('Price shown on the site (dollars)', 'number', p.price), desc: F('Description', 'area', p.description), stripe: F('Stripe payment link (starts with https://buy.stripe.com/)', 'text', p.stripe), on: F('Show on website', 'checkbox', p.active !== false) };
      var photo = p.photo || '', prev = h('div'), file = h('input', { type: 'file', accept: 'image/*' }), c = { dead: false };
      function pv() { prev.textContent = ''; if (photo) prev.appendChild(h('img', { src: photo, alt: '' })); }
      pv();
      file.addEventListener('change', function () {
        if (!file.files[0]) return; msg(m, 'Uploading photo…');
        pic(file.files[0], function (d) { if (!d) return msg(m, 'That file is not a photo I can read', 1); api('POST', 'img', { data: d }).then(function (r) { photo = r.url; pv(); msg(m, 'Photo added. Press Save changes to keep it.'); }).catch(function (e) { msg(m, e.message, 1); }); });
      });
      c.el = h('div', { class: 'card' }, f.name.w, f.price.w, f.desc.w, h('div', {}, h('label', {}, 'Photo'), file, prev), f.stripe.w, f.on.w,
        h('div', { class: 'row' }, h('button', { onclick: function () { c.dead = true; c.el.remove(); } }, 'Remove product')));
      c.get = function () { return { name: f.name.i.value, price: Number(f.price.i.value), description: f.desc.i.value, photo: photo, stripe: f.stripe.i.value, active: f.on.i.checked }; };
      cards.push(c); list.appendChild(c.el);
    }
    function save() {
      var out = cards.filter(function (c) { return !c.dead; }).map(function (c) { return c.get(); });
      api('PUT', 'products', { products: out }).then(function () { msg(m, 'Saved. Your website now shows these products.'); if (window.shopReload) window.shopReload(); }).catch(function (e) { msg(m, e.message, 1); });
    }
    w.appendChild(h('p', { class: 'muted' }, 'The price here is only what customers see. What they are charged comes from the Stripe link, so make a new Stripe link when you change a price.'));
    w.appendChild(list);
    w.appendChild(h('div', { class: 'row' }, h('button', { onclick: function () { add({ name: '', price: '', active: true }); } }, 'Add product'), h('button', { class: 'pri', onclick: save }, 'Save changes')));
    w.appendChild(m);
    api('GET', 'products').then(function (d) { if (d.products) return d.products; return fetch('products.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) { return j.products || []; }); }).catch(function () { return []; }).then(function (ps) { ps.forEach(add); });
  }

  function adminTab(w) {
    var list = h('div'), m = h('div'), u = F('New admin username', 'text'), p = F('Temporary password (at least 10 characters)', 'password');
    function load() {
      api('GET', 'admins').then(function (d) {
        list.textContent = '';
        d.admins.forEach(function (a) {
          list.appendChild(h('div', { class: 'row' }, h('span', {}, a.username + ' (' + a.role + ')'), a.role === 'owner' ? null : h('button', { onclick: function () { if (confirm('Remove ' + a.username + '?')) api('DELETE', 'admins/' + encodeURIComponent(a.username)).then(load).catch(function (e) { msg(m, e.message, 1); }); } }, 'Remove')));
        });
      }).catch(function (e) { msg(m, e.message, 1); });
    }
    w.appendChild(h('p', { class: 'muted' }, 'Admins can add and change products. Only you, the owner, can add or remove admins. Give each person their own login.'));
    w.appendChild(list);
    w.appendChild(h('div', { class: 'card' }, h('h3', {}, 'Add an admin'), u.w, p.w, h('div', { class: 'row' }, h('button', { class: 'pri', onclick: function () { api('POST', 'admins', { username: u.i.value, password: p.i.value }).then(function () { u.i.value = ''; p.i.value = ''; msg(m, 'Admin added. Tell them their username and password.'); load(); }).catch(function (e) { msg(m, e.message, 1); }); } }, 'Add admin'))));
    w.appendChild(m); load();
  }

  function pwTab(w) {
    var a = F('Current password', 'password'), b = F('New password (at least 10 characters)', 'password'), m = h('div');
    w.appendChild(a.w); w.appendChild(b.w);
    w.appendChild(h('div', { class: 'row' }, h('button', { class: 'pri', onclick: function () { api('POST', 'password', { current: a.i.value, next: b.i.value }).then(function () { a.i.value = ''; b.i.value = ''; msg(m, 'Password changed.'); }).catch(function (e) { msg(m, e.message, 1); }); } }, 'Change password')));
    w.appendChild(m);
  }

  window.openAdmin = function () {
    if (ov) return;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    ov = h('div', { id: 'adm', role: 'dialog', 'aria-label': 'Shop admin' }); box = h('div', { class: 'box' }); ov.appendChild(box); document.body.appendChild(ov); document.body.style.overflow = 'hidden';
    show(h('p', { class: 'muted' }, 'Loading…')); dash();
  };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
})();
