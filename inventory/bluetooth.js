// Direct Bluetooth printing to NIIMBOT printers with Web Bluetooth.
// Uses NiimBlueLib (@mmote/niimbluelib v0.50.1, MIT license), loaded from a CDN on first use.
(function () {
  'use strict';
  var A = window.App;
  var el = A.el;
  var LIB_URL = 'https://cdn.jsdelivr.net/npm/@mmote/niimbluelib@0.50.1/dist/umd/niimbluelib.min.js';
  var LIB_SRI = 'sha384-9IrzwALB/Fxshw3jH+2CAE29+SAOk4Sz9spwI51avb2A7APeZt61o1dt/ZnXG1mk';
  var client = null;
  var libPromise = null;
  var inited = false;
  var printing = false;

  function setErr(msg) { el('btErr').textContent = msg || ''; }
  function hasBluetooth() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }
  function connected() { return !!(client && client.isConnected()); }

  function refresh() {
    var on = connected();
    el('btConnect').classList.toggle('hidden', on);
    el('btPrint').classList.toggle('hidden', !on);
    el('btDisconnect').classList.toggle('hidden', !on);
    el('btConnect').disabled = printing || !hasBluetooth();
    el('btPrint').disabled = printing || !on;
    el('btDisconnect').disabled = printing;
    el('btPrint').textContent = printing ? 'Printing…' : 'Print labels via Bluetooth';
  }

  function friendly(e) {
    var msg = (e && e.message) ? String(e.message) : String(e || '');
    var name = (e && e.name) || '';
    if (/adapter|bluetooth.*(off|not available|disabled)/i.test(msg)) return 'Bluetooth is off or not available on this device. Turn Bluetooth on and try again.';
    if (name === 'NotFoundError' || /cancel|choos|no device/i.test(msg)) return 'No printer was chosen. Click “Connect NIIMBOT printer” again and pick your D110.';
    if (/GATT|network/i.test(msg)) return 'The printer did not answer. Move it closer, turn it on, and try again. Close the NIIMBOT app if it is open.';
    if (/timeout|timed out/i.test(msg)) return 'The printer did not answer in time. Turn it off and on, then try again.';
    if (!msg) return 'Bluetooth printing failed. Try again.';
    return msg.length > 300 ? msg.slice(0, 300) + '…' : msg;
  }

  function loadLib() {
    if (window.niimbluelib) return Promise.resolve(window.niimbluelib);
    if (libPromise) return libPromise;
    libPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = LIB_URL;
      s.integrity = LIB_SRI;
      s.crossOrigin = 'anonymous';
      s.onload = function () {
        if (window.niimbluelib) resolve(window.niimbluelib);
        else reject(new Error('The printer helper did not load. Try again.'));
      };
      s.onerror = function () {
        libPromise = null;
        reject(new Error('Could not load the printer helper. Check your internet connection and try again.'));
      };
      document.head.appendChild(s);
    });
    return libPromise;
  }

  async function connect() {
    setErr('');
    if (!hasBluetooth()) {
      setErr('This browser cannot print with Bluetooth. Use Chrome or Edge on Android or a computer. On an iPhone, use the PNG option.');
      return;
    }
    refresh();
    try {
      A.toast('Loading printer helper…');
      var lib = await loadLib();
      if (client) { try { await client.disconnect(); } catch (e) {} }
      client = new lib.NiimbotBluetoothClient();
      client.on('disconnect', function () {
        if (printing) setErr('The printer disconnected. Turn it on and connect again.');
        refresh();
      });
      refresh();
      A.toast('Pick your NIIMBOT printer in the list.');
      var info = await client.connect();
      var task = client.getPrintTaskType();
      refresh();
      var pname = (info && info.deviceName) || 'printer';
      A.toast('Connected to ' + pname + (task ? ' (' + task + ')' : '') + '.');
      if (!task) {
        setErr('Printer type was not detected. If printing fails, open “Printer not detected?” below and pick D110.');
      }
    } catch (e) {
      client = null;
      refresh();
      setErr(friendly(e));
    }
  }

  async function disconnect() {
    setErr('');
    if (client) { try { await client.disconnect(); } catch (e) {} }
    refresh();
  }

  async function printAll() {
    if (printing || !connected()) return;
    setErr('');
    var sheet = window.Labels.getSheet();
    if (!sheet.length) { setErr('Add labels to the sheet first, then connect and print.'); return; }
    var lib = window.niimbluelib;
    if (!lib) { setErr('The printer helper is not loaded. Connect the printer again.'); return; }
    var groups = [], seen = {};
    sheet.forEach(function (en) {
      if (!seen[en.id]) { seen[en.id] = { id: en.id, qty: 0 }; groups.push(seen[en.id]); }
      seen[en.id].qty++;
    });
    var picked = el('btTask').value;
    var taskName = client.getPrintTaskType() || (picked !== 'auto' ? picked : 'D110');
    var meta = client.getModelMetadata ? client.getModelMetadata() : null;
    var direction = (meta && meta.printDirection) || 'left';
    var density = (meta && meta.densityDefault) || 2;
    var dims = window.Labels.dims();
    printing = true;
    setErr('');
    refresh();
    try {
      for (var g = 0; g < groups.length; g++) {
        var grp = groups[g];
        var it = A.findItem(grp.id);
        if (!it) continue;
        el('btPrint').textContent = 'Printing ' + (g + 1) + ' of ' + groups.length + '…';
        var canvas = window.Labels.buildCanvas(it, dims.w, dims.h);
        var encoded = lib.ImageEncoder.encodeCanvas(canvas, lib.PageColorType.SingleColor, direction);
        var task = client.protocol.newPrintTask(taskName, {
          totalPages: grp.qty,
          density: density,
          pageColor: lib.PageColorType.SingleColor,
          statusPollIntervalMs: 120,
          statusTimeoutMs: 20000,
          pageTimeoutMs: 20000
        });
        try {
          await task.printInit();
          await task.printPage(encoded, grp.qty);
          await task.waitForPageFinished();
          await task.waitForFinished();
        } finally {
          try { await task.printEnd(); } catch (e2) {}
        }
        await new Promise(function (r) { setTimeout(r, 250); });
      }
      A.toast('Labels sent to the printer.');
      if (window.Labels && window.Labels.notifySheet) window.Labels.notifySheet();
    } catch (e) {
      setErr(friendly(e));
    } finally {
      printing = false;
      refresh();
    }
  }

  function init() {
    if (inited) { refresh(); return; }
    inited = true;
    el('btConnect').addEventListener('click', connect);
    el('btPrint').addEventListener('click', printAll);
    el('btDisconnect').addEventListener('click', disconnect);
    if (!hasBluetooth()) {
      el('btHint').textContent = 'Bluetooth printing needs Chrome or Edge on Android or a computer. In another browser, use the PNG option above.';
    }
    refresh();
  }

  window.Bt = { init: init, _loadLib: loadLib };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
