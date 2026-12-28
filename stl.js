/* Chris's 3D Shop - AI Print Designer: design parser, STL builder and 3D preview. */
(function () {
  'use strict';
  var CDN = 'https://cdn.jsdelivr.net/npm/manifold-3d@4.0.0/';
  var wasmP = null;

  function load() {
    if (!wasmP) {
      wasmP = import(CDN + 'manifold.js').then(function (mod) {
        return mod.default({ locateFile: function (f) { return CDN + f; } });
      }).then(function (wasm) {
        wasm.setup();
        return wasm;
      }).catch(function () {
        wasmP = null;
        throw new Error('Could not load the 3D builder. Check your internet connection and try again.');
      });
    }
    return wasmP;
  }

  function stripDesign(text) {
    return String(text || '').replace(/```[a-zA-Z]*\s*\n?[\s\S]*?```/g, function (block) {
      return /"parts"/.test(block) ? '' : block;
    }).replace(/\n{3,}/g, '\n\n').trim();
  }

  function findDesign(text) {
    var re = /```([a-zA-Z]*)\s*\n?([\s\S]*?)```/g, m, blocks = [];
    while ((m = re.exec(String(text || '')))) {
      if (/json|design/i.test(m[1]) || /"parts"/.test(m[2])) blocks.push(m[2].trim());
    }
    for (var i = blocks.length - 1; i >= 0; i--) {
      try {
        var d = JSON.parse(blocks[i]);
        if (d && Array.isArray(d.parts)) return normalize(d);
      } catch (e) { /* try the next block */ }
    }
    return null;
  }

  function arr(v, len, name) {
    if (!Array.isArray(v) || v.length !== len) throw new Error(name + ' needs ' + len + ' numbers.');
    return v.map(function (n) {
      n = Number(n);
      if (!isFinite(n)) throw new Error(name + ' has a value that is not a number.');
      return n;
    });
  }

  function one(list, i, isCut) {
    var s = list[i], label = (isCut ? 'cut ' : 'part ') + (i + 1);
    if (!s || typeof s !== 'object') throw new Error('The ' + label + ' is empty.');
    var shape = String(s.shape || '').toLowerCase(), out = { shape: shape };
    if (shape === 'box') {
      out.size = arr(s.size, 3, 'The size of ' + label);
      out.size.forEach(function (n) {
        if (n < 0.5 || n > 300) throw new Error('The size of ' + label + ' must be 0.5 to 300 mm.');
      });
    } else if (shape === 'cylinder') {
      var r = Number(s.r), h = Number(s.h);
      if (!(r >= 0.3 && r <= 250)) throw new Error('The radius of ' + label + ' must be 0.3 to 250 mm.');
      if (!(h >= 0.5 && h <= 300)) throw new Error('The height of ' + label + ' must be 0.5 to 300 mm.');
      out.r = r; out.h = h;
      if (s.r2 != null) {
        var r2 = Number(s.r2);
        if (!(r2 >= 0.05 && r2 <= 250)) throw new Error('The top radius of ' + label + ' must be 0.05 to 250 mm.');
        out.r2 = r2;
      }
    } else if (shape === 'sphere') {
      var sr = Number(s.r);
      if (!(sr >= 0.3 && sr <= 250)) throw new Error('The radius of ' + label + ' must be 0.3 to 250 mm.');
      out.r = sr;
    } else {
      throw new Error('The ' + label + ' has a shape the builder does not know: ' + (s.shape || 'none') + '.');
    }
    out.pos = s.pos == null ? [0, 0, 0] : arr(s.pos, 3, 'The position of ' + label);
    out.pos.forEach(function (n) {
      if (n < -600 || n > 600) throw new Error('The position of ' + label + ' is too far away.');
    });
    out.rot = s.rot == null ? [0, 0, 0] : arr(s.rot, 3, 'The rotation of ' + label);
    return out;
  }

  function normalize(d) {
    if (!d || typeof d !== 'object') throw new Error('The design is empty.');
    var parts = Array.isArray(d.parts) ? d.parts : [];
    var cuts = Array.isArray(d.cuts) ? d.cuts : [];
    if (!parts.length) throw new Error('The design has no parts.');
    if (parts.length > 30 || cuts.length > 30) throw new Error('The design has too many shapes.');
    return {
      name: String(d.name || 'my-part').trim().slice(0, 60) || 'my-part',
      parts: parts.map(function (_, i) { return one(parts, i, false); }),
      cuts: cuts.map(function (_, i) { return one(cuts, i, true); })
    };
  }

  async function build(design) {
    var d = normalize(design);
    var wasm = await load(), Manifold = wasm.Manifold;
    function solid(s) {
      var m;
      if (s.shape === 'box') m = Manifold.cube(s.size, true);
      else if (s.shape === 'cylinder') m = Manifold.cylinder(s.h, s.r, s.r2 == null ? s.r : s.r2, s.r2 != null || s.r > 12 ? 64 : 40, true);
      else m = Manifold.sphere(s.r, 32);
      if (s.rot[0] || s.rot[1] || s.rot[2]) m = m.rotate(s.rot);
      if (s.pos[0] || s.pos[1] || s.pos[2]) m = m.translate(s.pos);
      return m;
    }
    var pm = d.parts.map(solid);
    var body = pm.length === 1 ? pm[0] : Manifold.union(pm);
    if (d.cuts.length) body = Manifold.difference([body].concat(d.cuts.map(solid)));
    if (body.isEmpty()) throw new Error('The cuts removed the whole model. Ask the AI to make the cuts smaller or move them.');
    var bb = body.boundingBox();
    var size = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
    if (size[0] > 220 || size[1] > 220 || size[2] > 220) {
      throw new Error('The model is ' + size.map(Math.round).join(' x ') + ' mm. That is too big for our printer (max 220 x 220 x 220 mm). Ask the AI to make it smaller.');
    }
    var fin = body.translate([-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, -bb.min[2]]);
    var vol = fin.volume();
    var mesh = fin.getMesh(), vp = mesh.vertProperties, tv = mesh.triVerts, np = mesh.numProp, nt = tv.length / 3;
    var faces = new Float32Array(nt * 9);
    for (var i = 0; i < nt; i++) {
      for (var k = 0; k < 3; k++) {
        var v = tv[i * 3 + k] * np;
        faces[i * 9 + k * 3] = vp[v];
        faces[i * 9 + k * 3 + 1] = vp[v + 1];
        faces[i * 9 + k * 3 + 2] = vp[v + 2];
      }
    }
    try { body.delete(); fin.delete(); } catch (e) { /* ignore */ }
    return { name: d.name, size: size, cm3: vol / 1000, grams: (vol / 1000) * 1.24, triangles: nt, faces: faces };
  }

  function toStl(mesh) {
    var f = mesh.faces, n = mesh.triangles, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf), u8 = new Uint8Array(buf);
    var head = 'Chris 3D Shop AI Designer - ' + mesh.name, j = 0;
    for (var i = 0; i < head.length && j < 79; i++) {
      var c = head.charCodeAt(i);
      u8[j++] = c < 128 ? c : 45;
    }
    dv.setUint32(80, n, true);
    var o = 84;
    for (var t = 0; t < n; t++) {
      var a = t * 9;
      var ax = f[a], ay = f[a + 1], az = f[a + 2], bx = f[a + 3], by = f[a + 4], bz = f[a + 5], cx = f[a + 6], cy = f[a + 7], cz = f[a + 8];
      var ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
      dv.setFloat32(o + 12, ax, true); dv.setFloat32(o + 16, ay, true); dv.setFloat32(o + 20, az, true);
      dv.setFloat32(o + 24, bx, true); dv.setFloat32(o + 28, by, true); dv.setFloat32(o + 32, bz, true);
      dv.setFloat32(o + 36, cx, true); dv.setFloat32(o + 40, cy, true); dv.setFloat32(o + 44, cz, true);
      o += 48;
      dv.setUint16(o, 0, true);
      o += 2;
    }
    return buf;
  }

  function draw(canvas, mesh, yaw, pitch) {
    if (!canvas || !mesh) return;
    var W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var f = mesh.faces, n = mesh.triangles, cz = mesh.size[2] / 2;
    var rad = Math.sqrt(mesh.size[0] * mesh.size[0] + mesh.size[1] * mesh.size[1] + mesh.size[2] * mesh.size[2]) / 2 || 1;
    var sc = Math.min(W, H) * 0.40 / rad;
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var list = new Array(n);
    for (var t = 0; t < n; t++) {
      var a = t * 9, p = new Array(9);
      for (var k = 0; k < 3; k++) {
        var x = f[a + k * 3], y = f[a + k * 3 + 1], z = f[a + k * 3 + 2] - cz;
        var x1 = x * cy - y * sy, y1 = x * sy + y * cy;
        p[k * 3] = W / 2 + x1 * sc;
        p[k * 3 + 1] = H / 2 - (y1 * sp + z * cp) * sc;
        p[k * 3 + 2] = y1 * cp - z * sp;
      }
      var ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      var b = Math.abs((nx / l) * -0.35 + (ny / l) * 0.6 + (nz / l) * -0.72);
      list[t] = {
        d: (p[2] + p[5] + p[8]) / 3,
        c: 'rgb(' + Math.round(14 + 62 * b) + ',' + Math.round(36 + 128 * b) + ',' + Math.round(64 + 150 * b) + ')',
        p: p
      };
    }
    list.sort(function (a, b2) { return a.d - b2.d; });
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.7;
    for (var i = 0; i < n; i++) {
      var g = list[i];
      ctx.beginPath();
      ctx.moveTo(g.p[0], g.p[1]);
      ctx.lineTo(g.p[3], g.p[4]);
      ctx.lineTo(g.p[6], g.p[7]);
      ctx.closePath();
      ctx.fillStyle = g.c;
      ctx.strokeStyle = g.c;
      ctx.fill();
      ctx.stroke();
    }
  }

  window.Designer = { findDesign: findDesign, stripDesign: stripDesign, build: build, toStl: toStl, draw: draw };
})();
