(function () {
  'use strict';
  var A = window.App;
  var el = A.el;
  var sheet = [];
  var inited = false;
  var uid = 0;

  function labelDims() {
    var w = parseFloat(el('lblW').value), h = parseFloat(el('lblH').value);
    if (!(w >= 0.5 && w <= 8)) w = 2;
    if (!(h >= 0.3 && h <= 6)) h = 1;
    return { w: w, h: h };
  }

  function barcodeSvg(code) {
    var NS = 'http://www.w3.org/2000/svg';
    var bits = '';
    try { bits = window.Code128.encode(code); } catch (e) { bits = ''; }
    var quiet = 10;
    var w = (bits ? bits.length : 60) + quiet * 2;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + w + ' 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Barcode ' + code);
    if (!bits) return svg;
    var i = 0;
    while (i < bits.length) {
      if (bits.charAt(i) === '1') {
        var j = i;
        while (j < bits.length && bits.charAt(j) === '1') j++;
        var r = document.createElementNS(NS, 'rect');
        r.setAttribute('x', String(quiet + i));
        r.setAttribute('y', '0');
        r.setAttribute('width', String(j - i));
        r.setAttribute('height', '100');
        r.setAttribute('fill', '#000');
        svg.appendChild(r);
        i = j;
      } else {
        i++;
      }
    }
    return svg;
  }

  function render() {
    var d = labelDims();
    var sheetEl = el('labelSheet');
    sheetEl.style.setProperty('--lw', d.w + 'in');
    sheetEl.style.setProperty('--lh', d.h + 'in');
    sheetEl.innerHTML = '';
    sheet.forEach(function (entry) {
      var it = A.findItem(entry.id);
      if (!it) return;
      var box = document.createElement('div');
      box.className = 'lbl';
      var nm = document.createElement('div');
      nm.className = 'nm';
      nm.textContent = it.name;
      box.appendChild(nm);
      box.appendChild(barcodeSvg(it.code));
      var cd = document.createElement('div');
      cd.className = 'cd';
      cd.textContent = it.code;
      box.appendChild(cd);
      var rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'rm no-print';
      rm.textContent = '×';
      rm.title = 'Remove this label';
      rm.setAttribute('aria-label', 'Remove label for ' + it.name);
      rm.addEventListener('click', function () {
        sheet = sheet.filter(function (x) { return x.uid !== entry.uid; });
        render();
      });
      box.appendChild(rm);
      sheetEl.appendChild(box);
    });
  }

  function add(itemId, copies) {
    var it = A.findItem(itemId);
    if (!it) return;
    copies = Math.max(1, Math.min(100, Math.floor(Number(copies)) || 1));
    for (var i = 0; i < copies; i++) sheet.push({ uid: ++uid, id: itemId });
    A.showTab('labels');
    render();
    A.toast(copies === 1 ? 'Label added.' : copies + ' labels added.');
  }

  function fillItems() {
    var sel = el('lblItem');
    var cur = sel.value;
    var items = A.state.items;
    sel.innerHTML = '';
    if (!items.length) {
      var e = document.createElement('option');
      e.value = '';
      e.textContent = 'No items yet';
      sel.appendChild(e);
    }
    items.forEach(function (it) {
      var o = document.createElement('option');
      o.value = it.id;
      o.textContent = it.name + ' (' + it.code + ')';
      sel.appendChild(o);
    });
    if (cur && items.some(function (it) { return it.id === cur; })) sel.value = cur;
  }

  function init() {
    if (inited) { itemsChanged(); return; }
    inited = true;
    try {
      var w = localStorage.getItem('inv_lbl_w');
      var h = localStorage.getItem('inv_lbl_h');
      if (w) el('lblW').value = w;
      if (h) el('lblH').value = h;
    } catch (e) {}
    el('lblAdd').addEventListener('click', function () {
      if (!el('lblItem').value) { A.toast('Add an item first.', true); return; }
      add(el('lblItem').value, el('lblCopies').value);
    });
    el('lblPrint').addEventListener('click', function () {
      if (!sheet.length) { A.toast('Add some labels first.', true); return; }
      render();
      window.print();
    });
    el('lblClear').addEventListener('click', function () { sheet = []; render(); });
    function onSize() {
      var d = labelDims();
      try { localStorage.setItem('inv_lbl_w', d.w); localStorage.setItem('inv_lbl_h', d.h); } catch (e) {}
      render();
    }
    el('lblW').addEventListener('change', onSize);
    el('lblH').addEventListener('change', onSize);
    fillItems();
    render();
  }

  function itemsChanged() {
    if (!inited) return;
    fillItems();
    render();
  }

  function shown() {
    if (!inited) return;
    fillItems();
    render();
  }

  window.Labels = { init: init, add: add, itemsChanged: itemsChanged, shown: shown };
})();
