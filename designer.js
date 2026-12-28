/* Chris's 3D Shop - AI Print Designer: chat and design panel. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var chat = $('chat'), form = $('ask'), input = $('q'), send = $('send'), chips = $('chips');
  var dEmpty = $('dEmpty'), dCard = $('dCard'), dName = $('dName'), dSize = $('dSize'), dDim = $('dDim');
  var dGrams = $('dGrams'), dVol = $('dVol'), dTris = $('dTris'), dErr = $('dErr'), dDl = $('dDl'), view = $('dView');
  var history = [], busy = false, mesh = null, yaw = -0.65, pitch = -0.5, drag = null;

  function scrollDown() { chat.scrollTop = chat.scrollHeight; }

  function bubble(text, who) {
    var el = document.createElement('div');
    el.className = 'msg ' + who;
    el.textContent = text;
    chat.appendChild(el);
    scrollDown();
    return el;
  }

  function showError(text) {
    dEmpty.hidden = true;
    dCard.hidden = false;
    dErr.hidden = false;
    dErr.textContent = text;
    dDl.hidden = true;
    if (!mesh) view.hidden = true;
    scrollDown();
  }

  function showDesign(m) {
    mesh = m;
    dEmpty.hidden = true;
    dCard.hidden = false;
    dErr.hidden = true;
    dDl.hidden = false;
    view.hidden = false;
    dName.textContent = m.name;
    dSize.textContent = 'Ready to print';
    dDim.textContent = m.size.map(function (n) { return n.toFixed(1).replace(/\.0$/, ''); }).join(' \u00d7 ');
    dGrams.textContent = m.grams < 1 ? m.grams.toFixed(2) + ' g' : m.grams.toFixed(1) + ' g';
    dVol.textContent = m.cm3.toFixed(2) + ' cm\u00b3';
    dTris.textContent = String(m.triangles);
    yaw = -0.65; pitch = -0.5;
    render();
  }

  function render() {
    if (mesh) window.Designer.draw(view, mesh, yaw, pitch);
  }

  async function submit(text) {
    text = text.trim();
    if (!text || busy) return;
    busy = true;
    input.value = '';
    send.disabled = true;
    bubble(text, 'user');
    history.push({ role: 'user', content: text });
    var wait = bubble('Thinking\u2026', 'bot');
    wait.classList.add('typing');
    try {
      var res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'shop' },
        body: JSON.stringify({ messages: history.slice(-8) })
      });
      var data = {};
      try { data = await res.json(); } catch (e) { /* ignore */ }
      if (!res.ok || !data.reply) throw new Error(data.error || 'The AI helper did not answer. Try again in a minute.');
      var reply = String(data.reply);
      history.push({ role: 'assistant', content: reply });
      wait.classList.remove('typing');
      wait.textContent = window.Designer.stripDesign(reply) || 'Here is your design. Look at the panel.';
      scrollDown();
      var design = window.Designer.findDesign(reply);
      if (design) {
        try {
          dEmpty.hidden = true;
          dCard.hidden = false;
          dErr.hidden = false;
          dErr.textContent = 'Building your design\u2026';
          var m = await window.Designer.build(design);
          showDesign(m);
        } catch (e) {
          showError((e && e.message) || 'Could not build this design. Ask the AI to fix it.');
        }
      }
    } catch (e) {
      wait.classList.remove('typing');
      wait.className = 'msg err';
      wait.textContent = (e && e.message) || 'Could not reach the AI helper. Check your internet and try again.';
    } finally {
      busy = false;
      send.disabled = false;
      scrollDown();
      input.focus();
    }
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    submit(input.value);
  });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit(input.value);
    }
  });

  chips.addEventListener('click', function (e) {
    var b = e.target.closest('.chip');
    if (!b || busy) return;
    input.value = b.getAttribute('data-text') || '';
    input.focus();
  });

  dDl.addEventListener('click', function () {
    if (!mesh) return;
    var blob = new Blob([window.Designer.toStl(mesh)], { type: 'model/stl' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (mesh.name.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'my-part') + '.stl';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  });

  view.addEventListener('pointerdown', function (e) {
    drag = { x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch };
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', function (e) {
    if (!drag) return;
    yaw = drag.yaw + (e.clientX - drag.x) * 0.01;
    pitch = Math.max(-1.45, Math.min(1.45, drag.pitch + (e.clientY - drag.y) * 0.01));
    render();
  });
  function endDrag() { drag = null; }
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);
  window.addEventListener('resize', render);
})();
