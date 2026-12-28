// Read STL, OBJ, 3MF and G-code files in the browser and estimate print weight and time.
(function () {
  'use strict';

  function bad(msg) { var e = new Error(msg); e.user = true; return e; }

  // Add one triangle to the running volume and surface area totals (mm).
  function addTri(S, a, b, c) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    S.area += 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz);
    S.vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }

  function finish(S) {
    S.vol = Math.abs(S.vol);
    if (!(S.area > 0) || !(S.vol > 0)) throw bad('Could not find the volume of this model. Check that it is a closed shape.');
    return { kind: 'mesh', volumeCm3: S.vol / 1000, areaCm2: S.area / 100, grams: null, seconds: null };
  }

  // ---- STL (binary and text) ----
  function parseStl(buf) {
    var dv = new DataView(buf), u8 = new Uint8Array(buf), S = { vol: 0, area: 0 };
    var n = u8.length >= 84 ? dv.getUint32(80, true) : 0;
    if (n > 0 && u8.length >= 84 + n * 50 && u8.length <= 84 + n * 50 + 200) {
      var off = 84;
      for (var i = 0; i < n; i++, off += 50) {
        var a = [dv.getFloat32(off + 12, true), dv.getFloat32(off + 16, true), dv.getFloat32(off + 20, true)];
        var b = [dv.getFloat32(off + 24, true), dv.getFloat32(off + 28, true), dv.getFloat32(off + 32, true)];
        var c = [dv.getFloat32(off + 36, true), dv.getFloat32(off + 40, true), dv.getFloat32(off + 44, true)];
        addTri(S, a, b, c);
      }
    } else {
      var text = new TextDecoder().decode(buf);
      var re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g, m, pts = [];
      while ((m = re.exec(text))) {
        pts.push([+m[1], +m[2], +m[3]]);
        if (pts.length === 3) { addTri(S, pts[0], pts[1], pts[2]); pts = []; }
      }
      if (!S.area) throw bad('This STL file has no triangles.');
    }
    return finish(S);
  }

  // ---- OBJ ----
  function parseObj(text) {
    var vs = [], S = { vol: 0, area: 0 };
    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].trim();
      if (ln.slice(0, 2) === 'v ') {
        var p = ln.split(/\s+/);
        vs.push([+p[1], +p[2], +p[3]]);
      } else if (ln.slice(0, 2) === 'f ') {
        var q = ln.split(/\s+/), idx = [], j, k;
        for (j = 1; j < q.length; j++) {
          k = parseInt(q[j].split('/')[0], 10);
          if (!isFinite(k)) continue;
          if (k < 0) k = vs.length + k; else k -= 1;
          idx.push(vs[k]);
        }
        for (var t = 1; t + 1 < idx.length; t++) if (idx[0] && idx[t] && idx[t + 1]) addTri(S, idx[0], idx[t], idx[t + 1]);
      }
    }
    if (!S.area) throw bad('This OBJ file has no faces.');
    return finish(S);
  }

  // ---- G-code text ----
  function pickFilament(text, unit) {
    var re = new RegExp('filament\\s+used\\s*\\[' + unit + '\\]\\s*=\\s*([^\\n;]*)', 'i');
    var m = re.exec(text);
    if (!m) return null;
    var a = m[1].split(',').map(function (x) { return parseFloat(x); }).filter(function (x) { return isFinite(x); });
    return a.length ? a.reduce(function (s, x) { return s + x; }, 0) : null;
  }

  function parseDur(s) {
    var re = /(\d+)\s*(d(?:ays?)?|h(?:ours?|rs?)?|min(?:utes?)?|m|sec(?:onds?)?|s)\b/gi;
    var total = 0, m, any = false;
    while ((m = re.exec(s))) {
      var n = +m[1], u = m[2].toLowerCase().charAt(0);
      total += u === 'd' ? n * 86400 : u === 'h' ? n * 3600 : u === 'm' ? n * 60 : n;
      any = true;
    }
    return any ? total : null;
  }

  function parseGcode(text) {
    var out = { kind: 'gcode', grams: pickFilament(text, 'g'), cm3: pickFilament(text, 'cm3'), mm: pickFilament(text, 'mm'), seconds: null };
    if (out.mm == null) {
      var cm = /^;\s*Filament\s+used:\s*([0-9.]+)\s*m\b/im.exec(text);
      if (cm) out.mm = +cm[1] * 1000;
    }
    var m = /estimated printing time[^\n=]*=\s*([^\n]+)/i.exec(text);
    if (m) out.seconds = parseDur(m[1]);
    if (out.seconds == null) {
      m = /total estimated time:\s*([^\n]+)/i.exec(text);
      if (m) out.seconds = parseDur(m[1]);
    }
    if (out.seconds == null) {
      m = /;\s*TIME:\s*(\d+)/i.exec(text);
      if (m) out.seconds = +m[1];
    }
    return out;
  }

  // ---- 3MF: zip container with a model file, or a G-code file from a sliced 3MF ----
  async function zipEntries(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf);
    var eocd = -1, min = Math.max(0, u8.length - 65558);
    for (var i = u8.length - 22; i >= min; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw bad('This 3MF file is not valid. Export it again from your slicer.');
    var count = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true), list = [];
    for (var n = 0; n < count; n++) {
      if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) break;
      var nl = dv.getUint16(off + 28, true), el2 = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true);
      list.push({
        name: new TextDecoder().decode(u8.subarray(off + 46, off + 46 + nl)),
        method: dv.getUint16(off + 10, true),
        csize: dv.getUint32(off + 20, true),
        lho: dv.getUint32(off + 42, true)
      });
      off += 46 + nl + el2 + cl;
    }
    return list;
  }

  async function zipRead(buf, e) {
    var dv = new DataView(buf), u8 = new Uint8Array(buf);
    if (e.lho + 30 > u8.length) throw bad('This 3MF file is not valid. Export it again from your slicer.');
    var nl = dv.getUint16(e.lho + 26, true), el2 = dv.getUint16(e.lho + 28, true);
    var start = e.lho + 30 + nl + el2;
    var raw = u8.subarray(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method !== 8 || typeof DecompressionStream === 'undefined') throw bad('This browser cannot open 3MF files. Use Chrome or Edge, or upload an STL file.');
    var s = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  function parseM(s) {
    if (!s) return null;
    var n = s.trim().split(/\s+/).map(Number);
    return n.length === 12 && n.every(isFinite) ? n : null;
  }
  function m4(n) {
    return n ? [n[0], n[1], n[2], 0, n[3], n[4], n[5], 0, n[6], n[7], n[8], 0, n[9], n[10], n[11], 1] : null;
  }
  function ap(M, p) {
    return [p[0] * M[0] + p[1] * M[4] + p[2] * M[8] + M[12], p[0] * M[1] + p[1] * M[5] + p[2] * M[9] + M[13], p[0] * M[2] + p[1] * M[6] + p[2] * M[10] + M[14]];
  }
  function mmul(A, B) {
    var C = new Array(16);
    for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) {
      var s = 0;
      for (var k = 0; k < 4; k++) s += A[r * 4 + k] * B[k * 4 + c];
      C[r * 4 + c] = s;
    }
    return C;
  }

  function parseModelXml(text) {
    var doc = new DOMParser().parseFromString(text, 'application/xml');
    if (!doc || doc.getElementsByTagName('parsererror').length) throw bad('This 3MF model file is damaged. Export it again from your slicer.');
    var objs = {}, els = doc.getElementsByTagName('object'), i, j;
    for (i = 0; i < els.length; i++) {
      var oe = els[i], o = { vs: null, tri: null, comps: [] };
      var mesh = oe.getElementsByTagName('mesh')[0];
      if (mesh) {
        var vs = [], tri = [], v = mesh.getElementsByTagName('vertex'), t = mesh.getElementsByTagName('triangle');
        for (j = 0; j < v.length; j++) vs.push([+v[j].getAttribute('x'), +v[j].getAttribute('y'), +v[j].getAttribute('z')]);
        for (j = 0; j < t.length; j++) tri.push([+t[j].getAttribute('v1'), +t[j].getAttribute('v2'), +t[j].getAttribute('v3')]);
        o.vs = vs; o.tri = tri;
      }
      var cs = oe.getElementsByTagName('component');
      for (j = 0; j < cs.length; j++) o.comps.push({ id: cs[j].getAttribute('objectid'), m: m4(parseM(cs[j].getAttribute('transform'))) });
      objs[oe.getAttribute('id')] = o;
    }
    var items = doc.getElementsByTagName('item'), S = { vol: 0, area: 0 }, any = false;
    function walk(id, T) {
      var o = objs[id];
      if (!o) return;
      if (o.vs && o.tri) {
        var a, b, c, p, q, r, vs = o.vs;
        for (var k = 0; k < o.tri.length; k++) {
          var tr = o.tri[k];
          a = vs[tr[0]]; b = vs[tr[1]]; c = vs[tr[2]];
          if (!a || !b || !c) continue;
          if (T) { p = ap(T, a); q = ap(T, b); r = ap(T, c); } else { p = a; q = b; r = c; }
          addTri(S, p, q, r); any = true;
        }
      }
      for (var m = 0; m < o.comps.length; m++) {
        var cm = o.comps[m].m;
        walk(o.comps[m].id, T && cm ? mmul(cm, T) : (cm || T));
      }
    }
    if (items.length) {
      for (i = 0; i < items.length; i++) walk(items[i].getAttribute('objectid'), m4(parseM(items[i].getAttribute('transform'))));
    } else {
      for (var id2 in objs) walk(id2, null);
    }
    if (!any) throw bad('This 3MF model file has no triangles.');
    return finish(S);
  }

  async function parse3mf(buf) {
    var list = await zipEntries(buf), model = null, gcode = null, i, nm;
    for (i = 0; i < list.length; i++) {
      nm = list[i].name.toLowerCase();
      if (/\.gcode$/.test(nm) && !gcode) gcode = list[i];
      if (/\.model$/.test(nm) && (!model || /3dmodel\.model$/.test(nm))) model = list[i];
    }
    if (gcode) {
      var g = parseGcode(new TextDecoder().decode(await zipRead(buf, gcode)));
      if (g.grams != null || g.cm3 != null || g.mm != null || g.seconds != null) return g;
    }
    if (!model) throw bad('This 3MF file has no model or G-code inside. Export it again from your slicer.');
    return parseModelXml(new TextDecoder().decode(await zipRead(buf, model)));
  }

  async function parseFile(file) {
    var name = String(file && file.name || 'file').toLowerCase();
    var ext = name.slice(name.lastIndexOf('.') + 1);
    var buf;
    try {
      if (ext === 'gcode' || ext === 'gco' || ext === 'g') {
        buf = await file.arrayBuffer();
        var g = parseGcode(new TextDecoder().decode(buf));
        if (g.grams == null && g.cm3 == null && g.mm == null && g.seconds == null) throw bad('This G-code file does not say how much filament and time it needs. Save the G-code again from your slicer.');
        return g;
      }
      if (ext === 'stl') return parseStl(await file.arrayBuffer());
      if (ext === 'obj') return parseObj(await file.text());
      if (ext === '3mf') return await parse3mf(await file.arrayBuffer());
      throw bad('Unsupported file type. Use STL, OBJ, 3MF or G-code.');
    } catch (e) {
      if (e && e.user) throw e;
      throw bad('Could not read this file. Check that it is a valid ' + ext.toUpperCase() + ' file.');
    }
  }

  window.Mesh = { parseFile: parseFile, parseGcode: parseGcode };
})();
