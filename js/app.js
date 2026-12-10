/* Venue Scroller — player (#play, default) and screen maker (#edit). */
(function () {
  'use strict';
  const { TYPES, esc } = Widgets;
  const $ = s => document.querySelector(s);
  const W = 48, H = 27;
  const uid = () => Math.random().toString(36).slice(2, 9);
  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  // ---------- default / sample config ----------
  function wgt(type, x, y, w, h, props) { return Object.assign({ id: uid(), type, x, y, w, h }, JSON.parse(JSON.stringify(TYPES[type].def)), { x, y, w, h }, props || {}); }
  const PAL = [
    { bg: '#0f3b3a', ink: '#f4efe6', accent: '#ff6b3d', font: 'Archivo' },
    { bg: '#f4efe6', ink: '#14211f', accent: '#d9481c', font: 'Archivo' },
    { bg: '#14211f', ink: '#ffffff', accent: '#ffcf3d', font: 'Space Grotesk' },
    { bg: '#ff6b3d', ink: '#ffffff', accent: '#14211f', font: 'Bebas Neue' }
  ];
  function template(kind, i) {
    const p = Object.assign({ id: uid(), name: '', mult: 1, enabled: true, widgets: [] }, PAL[(i || 0) % PAL.length]);
    switch (kind) {
      case 'welcome': p.name = 'Welcome'; p.widgets = [
        wgt('text', 2, 2, 30, 2, { text: 'Welcome to', size: 56, weight: '400' }),
        wgt('text', 2, 4, 44, 6, { text: '{name}', size: 150, weight: '800' }),
        wgt('venue', 2, 12, 22, 4, { sName: false, size: 40 }),
        wgt('clock', 30, 16, 16, 5, { align: 'right' }),
        wgt('date', 24, 21, 22, 2, { align: 'right' }),
        wgt('ticker', 0, 25, 48, 2, { text: 'Free Wi-Fi: {wifi}  ·  Password: {password}  ·  {website}' })]; break;
      case 'weather': p.name = 'Weather & safety'; p.widgets = [wgt('weather', 1, 1, 46, 25)]; break;
      case 'schedule': p.name = "Today's schedule"; p.widgets = [
        wgt('text', 2, 1, 30, 4, { text: "What's on today", size: 96, weight: '800' }),
        wgt('date', 2, 5, 22, 2, { size: 40 }),
        wgt('list', 2, 8, 34, 17, { items: '10:00 am | Doors open\n11:30 am | Kids workshop\n1:00 pm | Live music on the lawn\n3:30 pm | Guided tour\n6:00 pm | Venue closes', size: 52 }),
        wgt('clock', 36, 1, 10, 3, { size: 80, align: 'right' })]; break;
      case 'wifi': p.name = 'Wi-Fi'; p.widgets = [
        wgt('text', 3, 3, 40, 4, { text: 'Get online', size: 120, weight: '800' }),
        wgt('wifi', 3, 9, 34, 13, { size: 64 })]; break;
      case 'countdown': p.name = 'Countdown'; p.widgets = [
        wgt('text', 3, 6, 42, 3, { text: 'Last entry in', size: 72, align: 'center' }),
        wgt('countdown', 3, 10, 42, 7, { time: '17:30', size: 220, align: 'center', done: 'Last entry has closed' })]; break;
      case 'notice': p.name = 'Notice'; p.widgets = [
        wgt('box', 2, 2, 44, 20, { bg: '#000000', op: 0.15, radius: 40 }),
        wgt('text', 5, 4, 38, 10, { text: 'Please keep exits clear', size: 130, weight: '800' }),
        wgt('text', 5, 14, 38, 6, { text: 'Ask any staff member if you need help.', size: 56, weight: '400' }),
        wgt('ticker', 0, 25, 48, 2, { text: '{name}  ·  {address}, {city}  ·  {phone}' })]; break;
      default: p.name = 'New page';
    }
    return p;
  }
  function sample() {
    return {
      v: 1, saved: 0,
      venue: { sample: true, name: 'Harbourside Hall', address: '12 Wharf Road', city: 'Pyrmont NSW', phone: '02 9000 0000', website: 'harbourside.example', wifiName: 'Harbourside-Guest', wifiPass: 'welcome2026', tz: 'Australia/Sydney', geohash: '', place: '', proxy: '' },
      settings: { base: 12, transition: 'fade', bar: true },
      pages: [template('welcome', 0), template('weather', 2), template('schedule', 1), template('wifi', 3)]
    };
  }
  function normalise(c) {
    if (!c || !Array.isArray(c.pages)) return sample();
    c.venue = Object.assign({}, sample().venue, { sample: false }, c.venue);
    c.settings = Object.assign({ base: 12, transition: 'fade', bar: true }, c.settings);
    const sd = JSON.parse(JSON.stringify(LiveData.DEFAULT_SAFETY));
    c.settings.safety = Object.assign(sd, c.settings.safety);
    if (!Array.isArray(c.settings.safety.temp)) c.settings.safety.temp = sd.temp;
    if (!Array.isArray(c.settings.safety.uv)) c.settings.safety.uv = sd.uv;
    c.assets = c.assets && typeof c.assets === 'object' ? c.assets : {};
    c.pages.forEach(p => { p.id = p.id || uid(); p.mult = +p.mult || 1; if (p.enabled == null) p.enabled = true; p.widgets = (p.widgets || []).map(w => Object.assign({}, TYPES[w.type] ? TYPES[w.type].def : {}, w, { id: w.id || uid() })); });
    // older setups kept images inside the widget: move them into the files list
    c.pages.forEach(p => p.widgets.forEach(w => {
      delete w.heatTips; delete w.uvTips;
      if (/^data:image\//.test(w.src || '')) { const id = uid(); c.assets[id] = { name: 'image', type: w.src.slice(5, w.src.indexOf(';')), data: w.src }; w.src = 'asset:' + id; }
    }));
    return c;
  }

  // ---------- browser storage (IndexedDB, falls back to localStorage) ----------
  let S = null;
  const store = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('venue-scroller', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, f) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('kv', mode); const q = f(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
    return {
      async get(k) { try { return await tx('readonly', o => o.get(k)); } catch (e) { return ls.get('vs-' + k); } },
      async set(k, v) { try { await tx('readwrite', o => o.put(JSON.parse(JSON.stringify(v)), k)); } catch (e) { ls.set('vs-' + k, v); } },
      async del(k) { try { await tx('readwrite', o => o.delete(k)); } catch (e) { ls.del('vs-' + k); } }
    };
  })();
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('venue-scroller') : null;

  async function load() {
    const c = (await store.get('config')) || ls.get('vs-local'); // vs-local: older versions
    S = normalise(c ? JSON.parse(JSON.stringify(c)) : sample());
    applyVenue();
  }
  function applyVenue() {
    Widgets.setVenue(S.venue); Widgets.setAssets(S.assets); Widgets.setSafety(S.settings.safety);
    LiveData.configure({ geohash: S.venue.geohash, proxy: S.venue.proxy });
  }
  // another tab (e.g. the screen maker) saved: update this screen straight away
  if (chan) chan.onmessage = async e => {
    if (e.data !== 'saved' || route !== 'play') return;
    const c = await store.get('config'); if (c) { S = normalise(c); applyVenue(); Player.restart(true); }
  };

  // ---------- backups ----------
  const MAX_BACKUPS = 20;
  // A backup is your setup only: pages, widgets, timing, venue details, safety levels and the
  // files you added (images). Looked-up data (weather, UV, air quality) is never included.
  function usedAssets(cfg) {
    const used = new Set();
    cfg.pages.forEach(p => p.widgets.forEach(w => { const m = /^asset:(.+)$/.exec(w.src || ''); if (m) used.add(m[1]); }));
    const out = {};
    for (const id of used) if (cfg.assets[id]) out[id] = cfg.assets[id];
    return out;
  }
  function packBackup(cfg) {
    const config = JSON.parse(JSON.stringify(cfg)); delete config.assets;
    return { app: 'venue-scroller', kind: 'backup', version: 2, exported: new Date().toISOString(), config, files: usedAssets(cfg) };
  }
  function unpackBackup(b) {
    if (b && b.kind === 'backup' && b.config) return Object.assign({}, b.config, { assets: b.files || {} });
    if (b && Array.isArray(b.pages)) return b; // older backup files
    throw new Error('not a backup');
  }
  async function addBackup(cfg, label) {
    const list = (await store.get('backups')) || [];
    list.unshift({ at: Date.now(), label, pages: cfg.pages.length, files: Object.keys(usedAssets(cfg)).length, backup: packBackup(cfg) });
    await store.set('backups', list.slice(0, MAX_BACKUPS));
  }
  function download(cfg) {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = 'venue-scroller-backup-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    const blob = new Blob([JSON.stringify(packBackup(cfg), null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- stage scaling ----------
  // the stage fills its frame (any shape); --k scales design px to this screen, then text is fitted to its boxes
  function fit(frame, stage) {
    const k = Math.min(frame.clientWidth / 1920, frame.clientHeight / 1080) || 1;
    stage.style.setProperty('--k', k);
    Widgets.fitText(stage);
    return k;
  }

  // ================= PLAYER =================
  const Player = (() => {
    const box = $('#layers'), bar = $('#bar i');
    let list = [], i = 0, t0 = 0, dur = 0, paused = false, pausedAt = 0, cur = null, loop = null;
    function pages() { return S.pages.filter(p => p.enabled && (p.widgets || []).length); }
    function durOf(p) { return Math.max(2, S.settings.base * (+p.mult || 1)) * 1000; }
    function show(n, resume) {
      list = pages();
      $('#pEmpty').hidden = !!list.length;
      if (!list.length) { box.innerHTML = ''; return; }
      i = (n + list.length) % list.length;
      const p = list[i];
      const st = document.createElement('div');
      st.className = 'stage t-' + S.settings.transition;
      Widgets.styleStage(st, p);
      st.innerHTML = Widgets.pageHTML(p);
      box.appendChild(st);
      Widgets.drawQR(st);
      fit(box, st);
      requestAnimationFrame(() => requestAnimationFrame(() => st.classList.add('in')));
      const old = cur; cur = st;
      if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 900); }
      dur = durOf(p);
      t0 = Date.now() - (resume || 0);
      ls.set('vs-pos', { id: p.id, el: resume || 0, at: Date.now() });
    }
    function frame() {
      if (route !== 'play') return;
      const el = paused ? pausedAt : Date.now() - t0;
      bar.style.width = Math.min(100, el / dur * 100) + '%';
      bar.parentElement.hidden = !S.settings.bar;
      if (!paused && el >= dur) show(i + 1);
      if (cur) Widgets.tick(cur);
      if (Date.now() % 5000 < 300) { const pos = ls.get('vs-pos'); if (pos && list[i]) ls.set('vs-pos', { id: list[i].id, el, at: Date.now() }); }
    }
    function start() {
      box.innerHTML = ''; cur = null;
      const pos = ls.get('vs-pos'); list = pages();
      let n = 0, el = 0;
      if (pos) { const k = list.findIndex(p => p.id === pos.id); if (k >= 0) { n = k; if (Date.now() - pos.at < 60000) el = Math.min(pos.el, durOf(list[k]) - 1000); } }
      show(n, el);
      clearInterval(loop); loop = setInterval(frame, 200);
    }
    function restart(keep) {
      const id = list[i] && list[i].id;
      const el = Date.now() - t0;
      list = pages();
      const k = keep ? list.findIndex(p => p.id === id) : -1;
      show(k >= 0 ? k : 0, k >= 0 ? Math.min(el, durOf(list[k]) - 1000) : 0);
    }
    function stop() { clearInterval(loop); box.innerHTML = ''; cur = null; }
    function pause() { paused = !paused; if (paused) pausedAt = Date.now() - t0; else t0 = Date.now() - pausedAt; $('#pPause').textContent = paused ? '▶' : '❚❚'; }
    window.addEventListener('resize', () => { if (cur) { fit(box, cur); } });
    $('#pNext').onclick = () => show(i + 1);
    $('#pPrev').onclick = () => show(i - 1);
    $('#pPause').onclick = pause;
    $('#pFull').onclick = () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen()).catch(() => {}); };
    document.addEventListener('keydown', e => {
      if (route !== 'play') return;
      if (e.key === 'ArrowRight') show(i + 1); else if (e.key === 'ArrowLeft') show(i - 1); else if (e.key === ' ') { e.preventDefault(); pause(); }
    });
    let hideT;
    const wake = () => { document.body.classList.add('awake'); clearTimeout(hideT); hideT = setTimeout(() => document.body.classList.remove('awake'), 3000); };
    ['mousemove', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, wake, { passive: true }));
    return { start, stop, restart, wake, current: () => cur };
  })();

  LiveData.subscribe(() => {
    const c = Player.current(); if (c && route === 'play') Widgets.refreshWeather(c, S.pages);
    if (route === 'edit') Editor.stage();
  });

  // ================= EDITOR =================
  const Editor = (() => {
    let cur = 0, sel = null, hist = [], dirty = false, histT = 0, draftT = 0;
    const stage = $('#estage'), frame = $('#frame');
    const page = () => S.pages[cur];
    const widget = () => page() && page().widgets.find(w => w.id === sel);

    function snapshot() { const now = Date.now(); if (now - histT > 600) { hist.push(JSON.stringify(S)); if (hist.length > 80) hist.shift(); } histT = now; }
    function changed(full) {
      dirty = true;
      clearTimeout(draftT); draftT = setTimeout(() => store.set('draft', { base: S.saved || 0, cfg: S }), 400);
      status('Unsaved changes', 'warn');
      if (full) render(); else { renderStage(); renderPages(); loopInfo(); }
    }
    function status(t, k) { const el = $('#status'); el.textContent = t; el.className = k || ''; }

    function loopInfo() {
      const on = S.pages.filter(p => p.enabled);
      const tot = on.reduce((a, p) => a + S.settings.base * p.mult, 0);
      $('#loopInfo').textContent = on.length + ' page' + (on.length === 1 ? '' : 's') + ' on · full loop ' + (tot >= 60 ? Math.floor(tot / 60) + ' min ' : '') + Math.round(tot % 60) + ' s';
    }

    function renderPages() {
      $('#pages').innerHTML = S.pages.map((p, k) =>
        '<li class="' + (k === cur ? 'on' : '') + (p.enabled ? '' : ' off') + '" data-k="' + k + '">' +
        '<span class="sw" style="background:' + esc(p.bg) + ';color:' + esc(p.ink) + '">' + (k + 1) + '</span>' +
        '<span class="nm">' + esc(p.name || 'Untitled') + '<small>' + Math.round(S.settings.base * p.mult * 10) / 10 + ' s · ×' + p.mult + (p.enabled ? '' : ' · off') + '</small></span>' +
        '<span class="pb"><button data-a="up" title="Move up">↑</button><button data-a="dn" title="Move down">↓</button><button data-a="dup">Copy</button><button data-a="del" class="danger">Delete</button></span></li>').join('');
    }
    function renderStage() {
      const p = page();
      if (!p) { stage.innerHTML = ''; return; }
      Widgets.styleStage(stage, p);
      stage.innerHTML = Widgets.pageHTML(p);
      const s = stage.querySelector('[data-id="' + sel + '"]');
      if (s) { s.classList.add('sel'); s.insertAdjacentHTML('beforeend', '<i class="rh"></i>'); }
      Widgets.drawQR(stage);
      fit(frame, stage);
    }
    function field(o, f, fallback) {
      const [k, label, kind, opts] = f, v = o[k] != null && o[k] !== '' ? o[k] : (fallback || '');
      const id = 'f-' + k;
      if (kind === 'chk') return '<label class="row" for="' + id + '">' + label + '<input type="checkbox" id="' + id + '" data-k="' + k + '"' + (o[k] ? ' checked' : '') + '></label>';
      if (kind === 'sel') return '<label for="' + id + '">' + label + '<select id="' + id + '" data-k="' + k + '">' + opts.map(x => '<option' + (String(x) === String(v) ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>';
      if (kind === 'area') return '<label for="' + id + '">' + label + '<textarea id="' + id + '" data-k="' + k + '" rows="4">' + esc(v) + '</textarea></label>';
      if (kind === 'img') { const a = S.assets[String(o.src || '').replace(/^asset:/, '')]; return '<label>' + label + '<input type="file" accept="image/*" data-k="' + k + '" data-img="1"></label>' + (o.src ? '<p class="hint">' + esc(a ? a.name : 'Image') + '</p><button data-clear="src">Remove image</button>' : ''); }
      const t = { num: 'number', color: 'color', time: 'time', datetime: 'datetime-local' }[kind] || 'text';
      return '<label for="' + id + '">' + label + '<input id="' + id + '" type="' + t + '" data-k="' + k + '" value="' + esc(v) + '"' + (kind === 'num' ? ' step="any"' : '') + '></label>';
    }
    function renderInsp() {
      const p = page(), w = widget(), el = $('#insp');
      if (!p) { el.innerHTML = '<p class="hint">Add a page to start.</p>'; return; }
      if (w) {
        el.innerHTML = '<div class="h"><h3>' + esc(TYPES[w.type].label) + '</h3><button data-act="desel">Page settings</button></div>' +
          '<div class="pos">' + ['x', 'y', 'w', 'h'].map(k => '<label>' + k.toUpperCase() + '<input type="number" data-k="' + k + '" value="' + w[k] + '"></label>').join('') + '</div>' +
          TYPES[w.type].f.map(f => field(w, f, f[2] === 'color' ? (f[0] === 'color' ? p.ink : '#000000') : '')).join('') +
          '<div class="row2"><button data-act="fwd">Bring forward</button><button data-act="back">Send back</button></div>' +
          '<div class="row2"><button data-act="wdup">Duplicate</button><button data-act="wdel" class="danger">Delete widget</button></div>';
        el.dataset.mode = 'w';
      } else {
        el.innerHTML = '<div class="h"><h3>Page</h3></div>' +
          field(p, ['name', 'Name', 'text']) +
          '<label for="f-mult">Time multiplier <b id="multOut">×' + p.mult + ' = ' + Math.round(S.settings.base * p.mult * 10) / 10 + ' s</b><input id="f-mult" type="range" min="0.25" max="5" step="0.25" data-k="mult" value="' + p.mult + '"></label>' +
          field(p, ['enabled', 'Show this page', 'chk']) +
          field(p, ['bg', 'Background', 'color']) + field(p, ['ink', 'Text colour', 'color']) + field(p, ['accent', 'Accent', 'color']) +
          field(p, ['font', 'Font', 'sel', ['Archivo', 'Bebas Neue', 'DM Serif Display', 'Space Grotesk']]) +
          '<p class="hint">Click a widget on the page to edit it, or add one from the bar above the page.</p>';
        el.dataset.mode = 'p';
      }
    }
    function render() {
      $('#venueLabel').textContent = S.venue.name || '';
      $('#sBase').value = S.settings.base; $('#sTrans').value = S.settings.transition; $('#sBar').checked = !!S.settings.bar;
      $('#addw').innerHTML = Object.entries(TYPES).map(([k, t]) => '<button data-add="' + k + '">+ ' + esc(t.label) + '</button>').join('');
      renderPages(); renderStage(); renderInsp(); loopInfo();
    }

    // --- inspector input ---
    $('#insp').addEventListener('input', e => {
      const k = e.target.dataset.k; if (!k || e.target.dataset.img) return;
      const o = $('#insp').dataset.mode === 'w' ? widget() : page(); if (!o) return;
      snapshot();
      let v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (e.target.type === 'number' || e.target.type === 'range') v = v === '' ? 0 : +v;
      if (['x', 'y', 'w', 'h'].includes(k)) v = Math.round(v);
      o[k] = v;
      if (o.type) clampW(o);
      if (k === 'mult') $('#multOut').textContent = '×' + v + ' = ' + Math.round(S.settings.base * v * 10) / 10 + ' s';
      changed(false);
    });
    $('#insp').addEventListener('change', async e => {
      if (!e.target.dataset.img) return;
      const f = e.target.files[0], w = widget(); if (!f || !w) return;
      snapshot();
      const data = await shrink(f); if (!data) return;
      const id = uid(); S.assets[id] = { name: f.name, type: data.slice(5, data.indexOf(';')), data }; w.src = 'asset:' + id;
      Widgets.setAssets(S.assets); changed(true);
    });
    $('#insp').addEventListener('click', e => {
      const a = e.target.dataset.act, c = e.target.dataset.clear, p = page(), w = widget();
      if (c && w) { snapshot(); w[c] = ''; changed(true); return; }
      if (!a) return;
      if (a === 'desel') { sel = null; render(); return; }
      if (!w) return;
      snapshot();
      const L = p.widgets, k = L.indexOf(w);
      if (a === 'fwd' && k < L.length - 1) [L[k], L[k + 1]] = [L[k + 1], L[k]];
      if (a === 'back' && k > 0) [L[k], L[k - 1]] = [L[k - 1], L[k]];
      if (a === 'wdup') { const n = Object.assign(JSON.parse(JSON.stringify(w)), { id: uid(), x: Math.min(w.x + 1, W - w.w), y: Math.min(w.y + 1, H - w.h) }); L.push(n); sel = n.id; }
      if (a === 'wdel') { L.splice(k, 1); sel = null; }
      changed(true);
    });
    function clampW(w) {
      w.w = Math.max(1, Math.min(W, w.w)); w.h = Math.max(1, Math.min(H, w.h));
      w.x = Math.max(0, Math.min(W - w.w, w.x)); w.y = Math.max(0, Math.min(H - w.h, w.y));
    }
    function shrink(file) {
      return new Promise(res => {
        const img = new Image(), u = URL.createObjectURL(file);
        img.onload = () => {
          const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(u);
          res(c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.82));
        };
        img.onerror = () => res('');
        img.src = u;
      });
    }

    // --- page list ---
    $('#pages').addEventListener('click', e => {
      const li = e.target.closest('li'); if (!li) return;
      const k = +li.dataset.k, a = e.target.dataset.a, P = S.pages;
      if (!a) { cur = k; sel = null; render(); return; }
      snapshot();
      if (a === 'up' && k > 0) { [P[k], P[k - 1]] = [P[k - 1], P[k]]; cur = k - 1; }
      if (a === 'dn' && k < P.length - 1) { [P[k], P[k + 1]] = [P[k + 1], P[k]]; cur = k + 1; }
      if (a === 'dup') { const n = JSON.parse(JSON.stringify(P[k])); n.id = uid(); n.name += ' copy'; n.widgets.forEach(w => w.id = uid()); P.splice(k + 1, 0, n); cur = k + 1; }
      if (a === 'del') { if (P.length === 1) { status('A show needs at least one page', 'warn'); return; } P.splice(k, 1); cur = Math.min(cur, P.length - 1); }
      sel = null; changed(true);
    });
    $('#bAddPage').onclick = () => { snapshot(); S.pages.splice(cur + 1, 0, template($('#tpl').value, S.pages.length)); cur = cur + 1; sel = null; changed(true); };
    $('#addw').addEventListener('click', e => {
      const t = e.target.dataset.add; if (!t || !page()) return;
      snapshot();
      const d = TYPES[t].def, w = wgt(t, d.x != null ? d.x : Math.floor((W - d.w) / 2), d.y != null ? d.y : Math.floor((H - d.h) / 2), d.w, d.h);
      page().widgets.push(w); sel = w.id; changed(true);
    });
    $('#sBase').oninput = e => { snapshot(); S.settings.base = Math.max(2, +e.target.value || 10); changed(false); if ($('#insp').dataset.mode === 'p') renderInsp(); };
    $('#sTrans').onchange = e => { snapshot(); S.settings.transition = e.target.value; changed(false); };
    $('#sBar').onchange = e => { snapshot(); S.settings.bar = e.target.checked; changed(false); };
    $('#bUndo').onclick = undo;
    function undo() { const h = hist.pop(); if (!h) return; S = normalise(JSON.parse(h)); applyVenue(); cur = Math.min(cur, S.pages.length - 1); sel = null; histT = 0; changed(true); }

    // --- drag & resize on stage ---
    let drag = null;
    stage.addEventListener('pointerdown', e => {
      const el = e.target.closest('.w');
      if (!el) { if (sel) { sel = null; renderStage(); renderInsp(); } return; }
      const w = page().widgets.find(x => x.id === el.dataset.id); if (!w) return;
      e.preventDefault();
      if (sel !== w.id) { sel = w.id; renderStage(); renderInsp(); }
      const node = stage.querySelector('[data-id="' + w.id + '"]');
      drag = { w, node, sx: e.clientX, sy: e.clientY, o: { x: w.x, y: w.y, w: w.w, h: w.h }, rs: e.target.classList.contains('rh'), moved: false };
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = Math.round((e.clientX - drag.sx) / (stage.clientWidth / W)), dy = Math.round((e.clientY - drag.sy) / (stage.clientHeight / H));
      if (!drag.moved && !dx && !dy) return;
      if (!drag.moved) { snapshot(); histT = 0; drag.moved = true; }
      const w = drag.w, o = drag.o;
      if (drag.rs) { w.w = o.w + dx; w.h = o.h + dy; } else { w.x = o.x + dx; w.y = o.y + dy; }
      clampW(w);
      drag.node.style.cssText = Widgets.posCSS(w);
    });
    const endDrag = () => { const m = drag && drag.moved; drag = null; if (m) changed(true); };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    document.addEventListener('keydown', e => {
      if (route !== 'edit') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      const w = widget(); if (!w) return;
      const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (m) { e.preventDefault(); snapshot(); w.x += m[0]; w.y += m[1]; clampW(w); changed(true); }
      if (e.key === 'Delete' || e.key === 'Backspace') { snapshot(); page().widgets.splice(page().widgets.indexOf(w), 1); sel = null; changed(true); }
    });
    new ResizeObserver(() => { if (route === 'edit') fit(frame, stage); }).observe(frame);
    // preview the shape of the real screen (saved in this browser)
    const shapeSel = $('#shape');
    const setShape = v => { const [a, b] = v.split('/').map(Number); frame.style.setProperty('--ar', a / b); shapeSel.value = v; ls.set('vs-shape', v); };
    shapeSel.onchange = () => setShape(shapeSel.value);
    setShape(ls.get('vs-shape') || '16/9');

    // --- venue dialog ---
    const dlg = $('#dVenue'), fv = $('#fVenue');
    $('#bVenue').onclick = () => {
      for (const el of fv.elements) if (el.name && el.name in S.venue) el.value = S.venue[el.name] || '';
      renderBackups();
      $('#sampleNote').hidden = !S.venue.sample;
      $('#locNow').textContent = S.venue.geohash ? 'Using BoM location: ' + (S.venue.place || S.venue.geohash) : 'No weather location set yet.';
      $('#locRes').innerHTML = ''; $('#testRes').innerHTML = '';
      dlg.showModal();
    };
    fv.addEventListener('input', e => {
      if (!e.target.name || !(e.target.name in S.venue)) return;
      snapshot(); S.venue[e.target.name] = e.target.value.trim(); S.venue.sample = false;
      applyVenue(); changed(false); $('#venueLabel').textContent = S.venue.name;
    });
    async function locSearch() {
      const q = $('#locQ').value.trim(); if (!q) return;
      $('#locRes').innerHTML = '<li>Searching BoM…</li>';
      try {
        const r = await LiveData.searchBom(q);
        $('#locRes').innerHTML = r.length ? r.slice(0, 8).map(x => '<li><button type="button" data-gh="' + esc(x.geohash) + '" data-nm="' + esc(x.name + ' ' + x.state + ' ' + (x.postcode || '')) + '">' + esc(x.name) + ', ' + esc(x.state) + ' ' + esc(x.postcode || '') + '</button></li>').join('') : '<li>No places found.</li>';
      } catch (err) { $('#locRes').innerHTML = '<li>Could not reach BoM (' + esc(err.message) + '). Set up the data proxy, then try again.</li>'; }
    }
    $('#locGo').onclick = locSearch;
    $('#locQ').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); locSearch(); } });
    $('#locRes').addEventListener('click', e => {
      const b = e.target.closest('[data-gh]'); if (!b) return;
      snapshot(); S.venue.geohash = b.dataset.gh; S.venue.place = b.dataset.nm.trim();
      $('#locNow').textContent = 'Using BoM location: ' + S.venue.place;
      applyVenue(); changed(false);
    });
    $('#bTest').onclick = async () => {
      $('#testRes').innerHTML = '<li>Testing…</li>';
      const r = await LiveData.test();
      $('#testRes').innerHTML = r.map(([n, ok, m]) => '<li class="' + (ok ? 'ok' : 'bad') + '">' + (ok ? '✓ ' : '✕ ') + esc(n) + ': ' + esc(m) + '</li>').join('');
    };
    // --- safety levels ---
    const dS = $('#dSafety'), SEV = ['Info', 'Take care', 'Caution', 'Danger'];
    const R = () => S.settings.safety;
    function lvHTML(sec, l, i) {
      const sev = '<select data-sec="' + sec + '" data-i="' + i + '" data-k="sev">' + SEV.map((n, v) => '<option value="' + v + '"' + (+l.sev === v ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>';
      const dir = sec === 'temp' ? '<select data-sec="temp" data-i="' + i + '" data-k="dir"><option value="above"' + (l.dir !== 'below' ? ' selected' : '') + '>At or above</option><option value="below"' + (l.dir === 'below' ? ' selected' : '') + '>At or below</option></select>' : '<span class="lvat">UV at or above</span>';
      return '<div class="lv" style="--lv:' + ['#2e9e5b', '#f2c230', '#ff8a1f', '#e5322d'][+l.sev || 0] + '">' +
        '<div class="lvrow">' + dir + '<input type="number" step="any" data-sec="' + sec + '" data-i="' + i + '" data-k="at" value="' + esc(l.at) + '" aria-label="Value"><span class="unit">' + (sec === 'temp' ? '°C' : '') + '</span>' +
        '<input data-sec="' + sec + '" data-i="' + i + '" data-k="name" value="' + esc(l.name) + '" placeholder="Name" aria-label="Level name">' + sev +
        '<button type="button" data-dellv="' + sec + '" data-i="' + i + '" title="Remove level">✕</button></div>' +
        '<label>Action shown on screen<input data-sec="' + sec + '" data-i="' + i + '" data-k="action" value="' + esc(l.action) + '" placeholder="Leave empty to show tips only"></label>' +
        '<label>Tips (one per line)<textarea rows="3" data-sec="' + sec + '" data-i="' + i + '" data-k="tips">' + esc(l.tips) + '</textarea></label></div>';
    }
    function sortLv() { R().temp.sort((a, b) => (a.dir === 'below') - (b.dir === 'below') || a.at - b.at); R().uv.sort((a, b) => a.at - b.at); }
    function renderSafety() {
      $('#sBasis').value = R().tempBasis || 'feels';
      $('#lvTemp').innerHTML = R().temp.map((l, i) => lvHTML('temp', l, i)).join('') || '<p class="hint">No temperature levels.</p>';
      $('#lvUV').innerHTML = R().uv.map((l, i) => lvHTML('uv', l, i)).join('') || '<p class="hint">No UV levels.</p>';
      sNow();
    }
    function sNow() {
      const L = LiveData.get(), r = LiveData.safety(L, R());
      const t = L.wx ? (R().tempBasis === 'air' ? L.wx.temp : L.wx.temp_feels_like) : null;
      $('#sNow').textContent = L.wx ? 'Right now: ' + (t != null ? Math.round(t) + '° → ' + (r.temp ? r.temp.name : 'no level') : 'no temperature') + ' · UV ' + (L.uv && L.uv.index != null ? L.uv.index.toFixed(0) : '–') + ' → ' + (r.uv ? r.uv.name : 'no level') + ' · status: ' + r.label : 'Live weather isn\'t loaded yet, so levels can\'t be previewed.';
    }
    $('#bSafety').onclick = () => { sortLv(); renderSafety(); dS.showModal(); };
    dS.addEventListener('close', () => { sortLv(); });
    $('#fSafety').addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'sBasis') { snapshot(); R().tempBasis = t.value; changed(false); sNow(); return; }
      const sec = t.dataset.sec; if (!sec) return;
      const l = R()[sec][+t.dataset.i]; if (!l) return;
      snapshot();
      l[t.dataset.k] = t.dataset.k === 'at' ? (t.value === '' ? 0 : +t.value) : t.dataset.k === 'sev' ? +t.value : t.value;
      if (t.dataset.k === 'sev') t.closest('.lv').style.setProperty('--lv', ['#2e9e5b', '#f2c230', '#ff8a1f', '#e5322d'][+t.value]);
      changed(false); sNow();
    });
    $('#fSafety').addEventListener('click', e => {
      const add = e.target.dataset.addlv, del = e.target.dataset.dellv;
      if (!add && !del) return;
      snapshot();
      if (add === 'temp') R().temp.push({ dir: 'above', at: 45, name: 'New level', sev: 3, action: '', tips: '' });
      if (add === 'uv') R().uv.push({ at: 14, name: 'New level', sev: 3, action: '', tips: '' });
      if (del) R()[del].splice(+e.target.dataset.i, 1);
      changed(false); renderSafety();
    });
    $('#sReset').onclick = () => { snapshot(); S.settings.safety = JSON.parse(JSON.stringify(LiveData.DEFAULT_SAFETY)); Widgets.setSafety(S.settings.safety); changed(false); renderSafety(); };

    // --- backups ---
    async function renderBackups() {
      const list = (await store.get('backups')) || [];
      $('#bkList').innerHTML = list.length ? list.map((b, k) => '<li><span>' + esc(new Date(b.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })) + ' · ' + esc(b.label) + ' · ' + b.pages + ' pages' + (b.files ? ' · ' + b.files + ' image' + (b.files === 1 ? '' : 's') : '') + '</span><button type="button" data-bk="' + k + '">Restore</button></li>').join('') : '<li class="hint">No backups yet. One is made every time you save.</li>';
    }
    function restore(cfg, what) {
      snapshot();
      S = normalise(JSON.parse(JSON.stringify(cfg))); applyVenue();
      cur = 0; sel = null; changed(true);
      status('Restored ' + what + '. Press Save to show it on screen.', 'warn');
      dlg.close();
    }
    $('#bkList').addEventListener('click', async e => {
      const k = e.target.dataset.bk; if (k == null) return;
      const list = (await store.get('backups')) || [];
      if (list[k]) restore(list[k].backup ? unpackBackup(list[k].backup) : list[k].cfg, 'the backup from ' + new Date(list[k].at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }));
    });
    $('#bExport').onclick = () => download(S);
    $('#fImport').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        const c = unpackBackup(JSON.parse(await f.text()));
        if (!Array.isArray(c.pages)) throw new Error('no pages');
        await addBackup(S, 'Before restoring ' + f.name);
        restore(c, f.name);
      } catch (err) { status('That file isn\'t a Venue Scroller backup', 'bad'); }
    };

    // --- save ---
    $('#bPublish').onclick = async () => {
      clearTimeout(draftT);
      S.saved = Date.now();
      S.assets = usedAssets(S); Widgets.setAssets(S.assets);
      try {
        await store.set('config', S);
        await addBackup(S, 'Saved');
        await store.del('draft');
        dirty = false;
        if (chan) chan.postMessage('saved');
        status('Saved. Screens open in this browser update straight away.', 'ok');
      } catch (e) { status('Could not save: ' + e.message + '. Download a backup to be safe.', 'bad'); }
    };
    window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

    async function open() {
      const d = await store.get('draft');
      if (d && d.cfg && (d.base || 0) === (S.saved || 0)) { S = normalise(d.cfg); applyVenue(); dirty = true; status('Unsaved changes restored', 'warn'); }
      cur = Math.min(cur, S.pages.length - 1); render();
    }
    return { open, stage: () => { if (!drag) renderStage(); } };
  })();

  // ---------- routing ----------
  let route = '';
  function go() {
    const r = location.hash === '#edit' ? 'edit' : 'play';
    if (r === route) return;
    route = r;
    $('#player').hidden = r !== 'play'; $('#editor').hidden = r !== 'edit';
    document.body.dataset.route = r;
    if (r === 'play') { Player.start(); Player.wake(); } else { Player.stop(); Editor.open(); }
  }
  window.addEventListener('hashchange', go);
  load().then(go);
})();
