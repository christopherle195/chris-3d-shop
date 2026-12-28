(function () {
  'use strict';
  var A = window.App;
  var el = A.el;
  var sheet = [];
  var inited = false;
  var uid = 0;
  var PRESETS = {
    'd110-12x40': { w: 40 / 25.4, h: 12 / 25.4 },
    'd110-15x30': { w: 30 / 25.4, h: 15 / 25.4 },
    'd110-15x50': { w: 50 / 25.4, h: 15 / 25.4 },
    'd110-12x22': { w: 22 / 25.4, h: 12 / 25.4 },
    'd110-14x30': { w: 30 / 25.4, h: 14 / 25.4 }
  };

  function labelDims() {
    var w = parseFloat(el('lblW').value), h = parseFloat(el('lblH').value);
    if (!(w >= 0.5 && w <= 8)) w = 40 / 25.4;
    if (!(h >= 0.3 && h <= 6)) h = 12 / 25.4;
    return { w: w, h: h };
  }

  function codeBits(code) {
    try { return window.Code128.encode(code); } catch (e) { return ''; }
  }

  // Tell the server that labels were made (sends an optional text alert).
  function notifyLabels(items) {
    if (!items || !items.length) return;
    A.api('POST', '/notify/label', { items: items.slice(0, 8) }).catch(function () {});
  }

  function sheetItems() {
    var groups = [], seen = {};
    sheet.forEach(function (en) {
      var it = A.findItem(en.id);
      if (!it) return;
      if (!seen[en.id]) { seen[en.id] = { name: it.name, copies: 0 }; groups.push(seen[en.id]); }
      seen[en.id].copies++;
    });
    return groups;
  }

  function barcodeSvg(code) {
    var NS = 'http://www.w3.org/2000/svg';
    var bits = codeBits(code);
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

  // Label image at the printer's dots per inch (203 dpi, NIIMBOT D110).
  // Width runs along the label (feed direction), height runs across the tape.
  function buildLabelCanvas(it, w, h) {
    var bits = codeBits(it.code);
    var dpi = 203;
    var W = Math.max(120, Math.round(w * dpi));
    var H = Math.max(60, Math.round(h * dpi));
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    var padX = Math.round(W * 0.035);
    var topPad = Math.round(H * 0.06);
    var namePx = Math.max(11, Math.round(H * 0.15));
    var codePx = Math.max(10, Math.round(H * 0.13));
    var bcH = Math.round(H * 0.46);
    ctx.font = 'bold ' + namePx + 'px Arial, Helvetica, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(it.name, W / 2, topPad, W - padX * 2);
    var bcTop = topPad + namePx + Math.round(H * 0.05);
    if (bits) {
      var total = bits.length + 20;
      var mw = (W - padX * 2) / total;
      var i = 0;
      while (i < bits.length) {
        if (bits.charAt(i) === '1') {
          var j = i;
          while (j < bits.length && bits.charAt(j) === '1') j++;
          var x1 = Math.round(padX + (10 + i) * mw);
          var x2 = Math.round(padX + (10 + j) * mw);
          ctx.fillRect(x1, bcTop, Math.max(1, x2 - x1), bcH);
          i = j;
        } else {
          i++;
        }
      }
    }
    ctx.font = codePx + 'px "Courier New", ui-monospace, monospace';
    ctx.textBaseline = 'bottom';
    ctx.fillText(it.code, W / 2, H - topPad, W - padX * 2);
    return c;
  }

  // Save the label picture for the NIIMBOT app.
  function downloadPng(it, w, h) {
    var c = buildLabelCanvas(it, w, h);
    var name = 'label-' + String(it.code).replace(/[^A-Za-z0-9._-]/g, '_') + '.png';
    return new Promise(function (resolve) {
      c.toBlob(function (blob) {
        if (!blob) { resolve(); return; }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        resolve();
      }, 'image/png');
    });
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
      box.className = 'lbl' + (d.h < 0.75 ? ' small' : '');
      var nm = document.createElement('div');
      nm.className = 'nm';
      nm.textContent = it.name;
      box.appendChild(nm);
      box.appendChild(barcodeSvg(it.code));
      var cd = document.createElement('div');
      cd.className = 'cd';
      cd.textContent = it.code;
      box.appendChild(cd);
      var dl = document.createElement('button');
      dl.type = 'button';
      dl.className = 'dl no-print';
      dl.textContent = 'PNG';
      dl.title = 'Download this label picture for the NIIMBOT app';
      dl.setAttribute('aria-label', 'Download label picture for ' + it.name);
      dl.addEventListener('click', function () {
        downloadPng(it, d.w, d.h).then(function () {
          A.toast('Label picture saved. Import it in the NIIMBOT app.');
          notifyLabels([{ name: it.name, copies: 1 }]);
        });
      });
      box.appendChild(dl);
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
    var preset = 'd110-12x40';
    try {
      var savedP = localStorage.getItem('inv_lbl_preset');
      if (savedP && (PRESETS[savedP] || savedP === 'custom')) preset = savedP;
    } catch (e) {}
    el('lblPreset').value = preset;
    if (preset === 'custom') {
      try {
        var w = localStorage.getItem('inv_lbl_w');
        var h = localStorage.getItem('inv_lbl_h');
        if (w) el('lblW').value = w;
        if (h) el('lblH').value = h;
      } catch (e) {}
    } else {
      el('lblW').value = PRESETS[preset].w.toFixed(3);
      el('lblH').value = PRESETS[preset].h.toFixed(3);
    }
    el('lblPreset').addEventListener('change', function () {
      var k = el('lblPreset').value;
      if (PRESETS[k]) {
        el('lblW').value = PRESETS[k].w.toFixed(3);
        el('lblH').value = PRESETS[k].h.toFixed(3);
        try {
          localStorage.setItem('inv_lbl_preset', k);
          localStorage.setItem('inv_lbl_w', el('lblW').value);
          localStorage.setItem('inv_lbl_h', el('lblH').value);
        } catch (e) {}
      } else {
        try { localStorage.setItem('inv_lbl_preset', 'custom'); } catch (e) {}
      }
      render();
    });
    el('lblAdd').addEventListener('click', function () {
      if (!el('lblItem').value) { A.toast('Add an item first.', true); return; }
      add(el('lblItem').value, el('lblCopies').value);
    });
    el('lblPrint').addEventListener('click', function () {
      if (!sheet.length) { A.toast('Add some labels first.', true); return; }
      render();
      notifyLabels(sheetItems());
      window.print();
    });
    el('lblPngAll').addEventListener('click', function () {
      if (!sheet.length) { A.toast('Add some labels first.', true); return; }
      var d = labelDims();
      var entries = sheet.map(function (en) { return A.findItem(en.id); }).filter(Boolean);
      if (!entries.length) return;
      notifyLabels(sheetItems());
      var k = 0;
      A.toast('Saving label pictures… Allow multiple downloads if your browser asks.');
      (function next() {
        if (k >= entries.length) return;
        downloadPng(entries[k], d.w, d.h).then(function () {
          k++;
          setTimeout(next, 350);
        });
      })();
    });
    el('lblClear').addEventListener('click', function () { sheet = []; render(); });
    function onSize() {
      el('lblPreset').value = 'custom';
      var d = labelDims();
      try {
        localStorage.setItem('inv_lbl_preset', 'custom');
        localStorage.setItem('inv_lbl_w', d.w);
        localStorage.setItem('inv_lbl_h', d.h);
      } catch (e) {}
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

  window.Labels = {
    init: init, add: add, itemsChanged: itemsChanged, shown: shown, downloadPng: downloadPng,
    buildCanvas: buildLabelCanvas, dims: labelDims, getSheet: function () { return sheet.slice(); },
    notifySheet: function () { notifyLabels(sheetItems()); }
  };
})();
