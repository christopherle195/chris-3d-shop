// 3D print price calculator: works by hand or from an uploaded file.
(function () {
  'use strict';
  var A = window.App, el = A.el;
  var inited = false;
  var loaded = null;
  var FIELDS = {
    pcMat: '1.24', pcFil: '20', pcGrams: '50', pcHours: '2', pcMargin: '50', pcQty: '1',
    pcInfill: '20', pcWall: '1.2', pcFlow: '7', pcWaste: '5', pcRate: '0.40', pcExtra: '0', pcMin: '5', pcLabor: '15'
  };
  var EMPTY_INFO = 'Use a G-code file from your slicer for exact weight and time. Use an STL, OBJ or 3MF model file for an estimate. Files must be in millimetres. You can also type the numbers yourself.';

  function num(id) { var v = parseFloat(el(id).value); return isFinite(v) ? v : 0; }
  function money(v) { return '$' + v.toFixed(2); }
  function dur(sec) {
    var h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    if (m === 60) { h++; m = 0; }
    return (h ? h + 'h ' : '') + m + 'm';
  }
  function save(id, v) { try { localStorage.setItem('inv_' + id, v); } catch (e) {} }

  function gcodeGrams(g, dens) {
    if (g.grams != null) return g.grams;
    if (g.cm3 != null) return g.cm3 * dens;
    if (g.mm != null) return g.mm * 2.40528 / 1000 * dens;
    return null;
  }

  function applyEstimate() {
    if (!loaded) return;
    var dens = parseFloat(el('pcMat').value) || 1.24;
    var g = null, secs = null, infill = 0;
    if (loaded.kind === 'gcode') {
      g = gcodeGrams(loaded, dens);
      secs = loaded.seconds;
    } else {
      infill = Math.min(100, Math.max(0, num('pcInfill')));
      var wall = Math.max(0.1, num('pcWall')), flow = Math.max(0.1, num('pcFlow'));
      var vol = loaded.volumeCm3 * 1000, area = loaded.areaCm2 * 100;
      var shell = Math.min(vol, area * wall);
      var plastic = shell + (vol - shell) * infill / 100;
      g = plastic / 1000 * dens;
      secs = plastic / flow;
    }
    if (g != null) el('pcGrams').value = Math.max(0, g).toFixed(1);
    if (secs != null) el('pcHours').value = Math.max(0, secs / 3600).toFixed(2);
    var bits = [];
    if (loaded.kind === 'mesh') bits.push('Model volume ' + loaded.volumeCm3.toFixed(1) + ' cm\u00b3.');
    if (g != null) bits.push((loaded.kind === 'gcode' ? 'Filament from file: about ' : 'Estimated filament: about ') + g.toFixed(1) + ' g.');
    else bits.push('The file does not say how much filament it uses. Type the weight yourself.');
    if (secs != null) bits.push((loaded.kind === 'gcode' ? 'Print time from file: about ' : 'Estimated print time: about ') + dur(secs) + '.');
    else bits.push('The file does not say how long it takes. Type the time yourself.');
    if (loaded.kind === 'mesh') bits.push('This is an estimate at ' + infill + '% infill. A sliced G-code file gives exact numbers. You can change any number.');
    el('pcFileInfo').textContent = loaded.name + ' \u00b7 ' + bits.join(' ');
    calc();
  }

  function calc() {
    var fil = num('pcFil'), waste = num('pcWaste'), grams = num('pcGrams'), hours = num('pcHours');
    var rate = num('pcRate'), extra = num('pcExtra'), mins = num('pcMin'), lr = num('pcLabor'), margin = num('pcMargin');
    var qty = Math.max(1, Math.floor(num('pcQty') || 1));
    var mat = grams * (1 + waste / 100) / 1000 * fil;
    var mach = hours * rate;
    var lab = mins / 60 * lr;
    var cost = mat + mach + lab + extra;
    var out = el('pcOut'), note = el('pcNote');
    if (margin < 0 || margin > 95) {
      out.innerHTML = '';
      note.textContent = 'Profit margin must be between 0 and 95 percent.';
      return;
    }
    var price = cost / (1 - margin / 100);
    var profit = price - cost;
    function box(k, v, hl) { return '<div class="pcbox' + (hl ? ' hl' : '') + '"><span>' + k + '</span><b>' + v + '</b></div>'; }
    out.innerHTML =
      box('Material', money(mat)) +
      box('Machine time', money(mach)) +
      box('Labor', money(lab)) +
      box('Packaging and other', money(extra)) +
      box('Cost each', money(cost)) +
      box('Sell price each', money(price), true) +
      box('Profit each', money(profit)) +
      box('Total for ' + qty + ' print' + (qty === 1 ? '' : 's'), money(price * qty));
    note.textContent = 'Cost each: ' + money(cost) + '. Sell each print for ' + money(price) + ' to get a ' + margin + '% profit margin.';
  }

  async function onFile() {
    el('pcErr').textContent = '';
    var f = el('pcFile').files && el('pcFile').files[0];
    if (!f) { loaded = null; return; }
    if (f.size > 120 * 1024 * 1024) { loaded = null; el('pcFileInfo').textContent = ''; el('pcErr').textContent = 'That file is too big (over 120 MB).'; return; }
    el('pcFileInfo').textContent = 'Reading ' + f.name + '\u2026';
    try {
      if (!window.Mesh) throw new Error('The file reader did not load. Reload the page and try again.');
      var res = await window.Mesh.parseFile(f);
      res.name = f.name;
      loaded = res;
      applyEstimate();
    } catch (err) {
      loaded = null;
      el('pcFileInfo').textContent = EMPTY_INFO;
      el('pcErr').textContent = (err && err.message) || 'Could not read this file. Try another file.';
      calc();
    }
  }

  function init() {
    if (inited) return;
    inited = true;
    Object.keys(FIELDS).forEach(function (id) {
      var v = null;
      try { v = localStorage.getItem('inv_' + id); } catch (e) {}
      el(id).value = v == null || v === '' ? FIELDS[id] : v;
      if (el(id).value !== (v == null || v === '' ? FIELDS[id] : v)) el(id).value = FIELDS[id];
    });
    el('tab-pricing').addEventListener('input', function (e) {
      var id = e.target.id;
      if (id && FIELDS[id]) save(id, e.target.value);
      if (id === 'pcMat' || id === 'pcInfill' || id === 'pcWall' || id === 'pcFlow') applyEstimate();
      else calc();
    });
    el('pcFile').addEventListener('change', onFile);
    el('pcFileInfo').textContent = EMPTY_INFO;
    calc();
  }

  window.Pricing = { init: init };
})();
