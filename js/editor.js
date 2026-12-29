/* The controller (screen maker). Edits the setup and saves it in this browser;
   screens open in the same browser pick up each save straight away. */
(async function () {
  'use strict';
  const VS = window.VenueScroller, esc = VS.esc, uid = VS.uid, ls = VS.ls, $ = s => document.querySelector(s);
  const W = VS.COLS, H = VS.ROWS;
  let S = await VS.boot();
  const setS = c => { S = VS.config = c; };
  const fit = VS.fit;
  const TYPES = VS.widgets;
  const hasWeather = () => !!(window.LiveData && VS.addons.weather);
  const safetyRules = () => VS.ctx().addonSettings('weather').safety;

  const Editor = (() => {
    let cur = 0, sel = null, hist = [], dirty = false, histT = 0, draftT = 0;
    const stage = $('#estage'), frame = $('#frame');
    const page = () => S.pages[cur];
    const widget = () => page() && page().widgets.find(w => w.id === sel);

    function snapshot() { const now = Date.now(); if (now - histT > 600) { hist.push(JSON.stringify(S)); if (hist.length > 80) hist.shift(); } histT = now; }
    function changed(full) {
      dirty = true;
      clearTimeout(draftT); draftT = setTimeout(() => VS.store.set('draft', { base: S.saved || 0, cfg: S }), 400);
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
        '<span class="nm">' + esc(p.name || 'Untitled') + '<small>' + Math.round(S.settings.base * p.mult * 10) / 10 + ' s · ×' + p.mult + (p.enabled ? '' : ' · off') + (p.schedule && p.schedule.on ? ' · 🕑 ' + esc(VS.scheduleText(p)) : '') + (p.weather && p.weather.on ? ' · ☂ weather' : '') + '</small></span>' +
        '<span class="pb"><button data-a="up" title="Move up">↑</button><button data-a="dn" title="Move down">↓</button><button data-a="dup">Copy</button><button data-a="del" class="danger">Delete</button></span></li>').join('');
    }
    function renderStage() {
      const p = page();
      if (!p) { stage.innerHTML = ''; return; }
      VS.draw(stage, p);
      const s = stage.querySelector('[data-id="' + sel + '"]');
      if (s) { s.classList.add('sel'); s.insertAdjacentHTML('beforeend', '<i class="rh"></i>'); }
      fit(frame, stage);
    }
    // every colour used anywhere in the setup, most used first
    function usedColours() {
      const n = new Map(), add = v => { if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) { const c = v.toLowerCase(); n.set(c, (n.get(c) || 0) + 1); } };
      S.pages.forEach(p => { add(p.bg); add(p.ink); add(p.accent); (p.widgets || []).forEach(w => Object.values(w).forEach(add)); });
      return [...n.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
    }
    // a short name for a widget: its type, plus a hint of its text
    function wName(w) {
      const def = TYPES[w.type], hint = String(w.text || w.title || w.label || w.station || '').replace(/\s+/g, ' ').trim();
      return (def ? def.label : w.type) + (hint ? ': ' + (hint.length > 16 ? hint.slice(0, 15) + '…' : hint) : '');
    }
    function field(o, f, fallback) {
      const [k, label, kind, opts] = f, v = o[k] != null && o[k] !== '' ? o[k] : (fallback || '');
      const id = 'f-' + k;
      if (kind === 'chk') return '<label class="row" for="' + id + '">' + label + '<input type="checkbox" id="' + id + '" data-k="' + k + '"' + (o[k] ? ' checked' : '') + '></label>';
      if (kind === 'sel') return '<label for="' + id + '">' + label + '<select id="' + id + '" data-k="' + k + '">' + (typeof opts === 'function' ? opts(S) : opts).map(x => '<option' + (String(x) === String(v) ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>';
      if (kind === 'area') return '<label for="' + id + '">' + label + '<textarea id="' + id + '" data-k="' + k + '" rows="4">' + esc(v) + '</textarea></label>';
      if (kind === 'img') { const a = S.assets[String(o.src || '').replace(/^asset:/, '')]; return '<label>' + label + '<input type="file" accept="image/*" data-k="' + k + '" data-img="1"></label>' + (o.src ? '<p class="hint">' + esc(a ? a.name : 'Image') + '</p><button data-clear="src">Remove image</button>' : ''); }
      if (kind === 'color') {
        const used = usedColours().filter(c => c !== String(v).toLowerCase()).slice(0, 14);
        return '<label for="' + id + '">' + label + '<input id="' + id + '" type="color" data-k="' + k + '" value="' + esc(v) + '"></label>' +
          (used.length ? '<div class="swatches" aria-label="Colours already used">' + used.map(c => '<button type="button" class="swc" data-swk="' + k + '" data-sw="' + c + '" style="background:' + c + '" title="' + c + '"></button>').join('') + '</div>' : '');
      }
      if (kind === 'password') return '<label for="' + id + '">' + label + '<input id="' + id + '" type="password" data-k="' + k + '" value="' + esc(v) + '" autocomplete="new-password" spellcheck="false" oncopy="return false" oncut="return false" ondragstart="return false"></label>';
      const t = { num: 'number', color: 'color', time: 'time', datetime: 'datetime-local' }[kind] || 'text';
      return '<label for="' + id + '">' + label + '<input id="' + id + '" type="' + t + '" data-k="' + k + '" value="' + esc(v) + '"' + (kind === 'num' ? ' step="any"' : '') + '></label>';
    }
    function scheduleHTML(p) {
      const sc = p.schedule || {}, D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], order = [1, 2, 3, 4, 5, 6, 0];
      const now = VS.pageActive(p, S);
      return '<fieldset class="sched"><legend>When to show</legend>' +
        '<label class="row" for="f-sch-on">Only at certain times<input type="checkbox" id="f-sch-on" data-sch="on"' + (sc.on ? ' checked' : '') + '></label>' +
        (sc.on ? '<div class="days" role="group" aria-label="Days">' + order.map(i => '<label><input type="checkbox" data-sch="d' + i + '"' + (sc.days && sc.days[i] ? ' checked' : '') + '>' + D[i] + '</label>').join('') + '</div>' +
          '<p class="hint">No days ticked means every day.</p>' +
          '<div class="pos two"><label>From<input type="time" data-sch="from" value="' + esc(sc.from || '') + '"></label><label>Until<input type="time" data-sch="to" value="' + esc(sc.to || '') + '"></label></div>' +
          '<div class="pos two"><label>Start date<input type="date" data-sch="start" value="' + esc(sc.start || '') + '"></label><label>End date<input type="date" data-sch="end" value="' + esc(sc.end || '') + '"></label></div>' +
          '<p class="hint" id="schNow">' + esc(VS.scheduleText(p)) + ' · ' + (now ? 'showing now' : 'not showing right now') + ' (venue time)</p>' : '') +
        '</fieldset>';
    }
    function weatherHTML(p) {
      const wr = p.weather || {};
      const on = VS.weatherOk(p);
      return '<fieldset class="sched"><legend>Weather rules</legend>' +
        '<label class="row" for="f-wx-on">Only in certain weather<input type="checkbox" id="f-wx-on" data-wx="on"' + (wr.on ? ' checked' : '') + '></label>' +
        (wr.on ? '<label for="f-wx-any">Show the page when<select id="f-wx-any" data-wx="any"><option value="all"' + (wr.any ? '' : ' selected') + '>all of these are true</option><option value="any"' + (wr.any ? ' selected' : '') + '>any of these is true</option></select></label>' +
          '<label for="f-wx-source">Weather from<select id="f-wx-source" data-wx="source"><option value="public"' + (wr.source === 'station' ? '' : ' selected') + '>Public forecast (venue weather feed)</option><option value="station"' + (wr.source === 'station' ? ' selected' : '') + '>Our weather station</option></select></label>' +
          (wr.source === 'station' ? '<label for="f-wx-stationId">Weather station ID (blank = the one already set up on this screen)<input type="text" id="f-wx-stationId" data-wx="stationId" value="' + esc(wr.stationId || '') + '"></label>' +
            '<label for="f-wx-stationKey">Station API key (blank = use the data worker\'s key)<input type="password" id="f-wx-stationKey" data-wx="stationKey" autocomplete="off" value="' + esc(wr.stationKey || '') + '"></label>' +
            '<p class="hint">The station only reports now, so the rain-chance rules are ignored. If it can\'t be read, the page shows.</p>' : '') +
          VS.WX_RULES.map(([k, label, kind]) => kind === 'chk' ? '<label class="row" for="f-wx-' + k + '">' + label + '<input type="checkbox" id="f-wx-' + k + '" data-wx="' + k + '"' + (wr[k] ? ' checked' : '') + '></label>' :
            '<label for="f-wx-' + k + '">' + label + '<input type="number" step="any" id="f-wx-' + k + '" data-wx="' + k + '" value="' + esc(wr[k] == null ? '' : wr[k]) + '"></label>').join('') +
          '<p class="hint" id="wxNow">Leave a rule blank to ignore it. ' + (on ? 'Passing now, or no weather data yet, so the page shows.' : 'Hidden by the weather right now.') + ' Uses the venue weather feed (updates every 10 minutes).</p>' : '') +
        '</fieldset>';
    }
    function bgWxHTML(p) {
      const b = p.bgWx || {}, M = Object.entries(VS.WG), m = VS.WG[b.metric] ? b.metric : 'temp';
      return '<fieldset class="sched"><legend>Weather background</legend>' +
        '<label class="row" for="f-bgwx-on">Colour the background by the weather<input type="checkbox" id="f-bgwx-on" data-bgwx="on"' + (b.on ? ' checked' : '') + '></label>' +
        (b.on ? '<label for="f-bgwx-metric">Colour by<select id="f-bgwx-metric" data-bgwx="metric">' + M.map(([k, v]) => '<option value="' + k + '"' + (k === m ? ' selected' : '') + '>' + esc(v.label) + '</option>').join('') + '</select></label>' +
          '<label for="f-bgwx-source">Weather from<select id="f-bgwx-source" data-bgwx="source"><option value="public"' + (b.source === 'station' ? '' : ' selected') + '>Public forecast (venue weather feed)</option><option value="station"' + (b.source === 'station' ? ' selected' : '') + '>Our weather station</option></select></label>' +
          (b.source === 'station' ? '<label for="f-bgwx-stationId">Weather station ID (blank = the one already set up on this screen)<input type="text" id="f-bgwx-stationId" data-bgwx="stationId" value="' + esc(b.stationId || '') + '"></label>' +
            '<label for="f-bgwx-stationKey">Station API key (blank = use the data worker\'s key)<input type="password" id="f-bgwx-stationKey" data-bgwx="stationKey" autocomplete="off" value="' + esc(b.stationKey || '') + '"></label>' : '') +
          '<label for="f-bgwx-min">Lowest colour at (blank = ' + VS.WG[m].min + ')<input type="number" step="any" id="f-bgwx-min" data-bgwx="min" value="' + esc(b.min == null ? '' : b.min) + '"></label>' +
          '<label for="f-bgwx-max">Highest colour at (blank = ' + VS.WG[m].max + ')<input type="number" step="any" id="f-bgwx-max" data-bgwx="max" value="' + esc(b.max == null ? '' : b.max) + '"></label>' +
          '<p class="hint">Replaces the background colour below while there is a reading; without one the plain colour shows. Wind and humidity from the station use the same scale. The station has no rain-chance reading.</p>' : '') +
        '</fieldset>';
    }
    function renderInsp() {
      const p = page(), w = widget(), el = $('#insp');
      if (!p) { el.innerHTML = '<p class="hint">Add a page to start.</p>'; return; }
      if (w) {
        const def = TYPES[w.type];
        el.innerHTML = '<button data-act="desel" class="back" title="Back to the page (Esc)">← ' + esc(p.name || 'Page') + '</button>' +
          '<div class="h"><h3>' + esc(def ? def.label : w.type) + '</h3></div>' +
          (def ? '<p class="hint">From add-on: ' + esc((VS.addons[def.addon] || {}).name || def.addon) + '</p>' : '<p class="hint">The add-on for this widget isn\'t loaded. Add it under Add-ons, or delete the widget.</p>') +
          '<div class="pos">' + ['x', 'y', 'w', 'h'].map(k => '<label>' + k.toUpperCase() + '<input type="number" data-k="' + k + '" value="' + w[k] + '"></label>').join('') + '</div>' +
          (def ? def.fields.filter(f => !f[4] || f[4](w)) : []).map(f => field(w, f, f[2] === 'color' ? (f[0] === 'color' ? p.ink : '#000000') : '')).join('') +
          '<div class="row2"><button data-act="fwd">Bring forward</button><button data-act="back">Send back</button></div>' +
          '<div class="row2"><button data-act="wdup">Duplicate</button><button data-act="wdel" class="danger">Delete widget</button></div>';
        el.dataset.mode = 'w';
      } else {
        el.innerHTML = '<div class="h"><h3>Page</h3></div>' +
          field(p, ['name', 'Name', 'text']) +
          '<label for="f-mult">Time multiplier <b id="multOut">×' + p.mult + ' = ' + Math.round(S.settings.base * p.mult * 10) / 10 + ' s</b><input id="f-mult" type="range" min="0.25" max="5" step="0.25" data-k="mult" value="' + p.mult + '"></label>' +
          field(p, ['enabled', 'Show this page', 'chk']) +
          scheduleHTML(p) + weatherHTML(p) + bgWxHTML(p) +
          field(p, ['bg', 'Background', 'color']) + field(p, ['ink', 'Text colour', 'color']) + field(p, ['accent', 'Accent', 'color']) +
          field(p, ['font', 'Font', 'sel', S.settings.fonts]) +
          '<h3 class="sub">Widgets on this page</h3>' +
          ((p.widgets || []).length ? '<ul class="wlist">' + p.widgets.slice().reverse().map(w => '<li><button data-pick="' + esc(w.id) + '">' + esc(wName(w)) + '</button></li>').join('') + '</ul><p class="hint">Top of the list is in front.</p>' : '<p class="hint">None yet. Add one from the bar above the page.</p>');
        el.dataset.mode = 'p';
      }
    }
    function render() {
      $('#venueLabel').textContent = S.venue.name || '';
      $('#sBase').value = S.settings.base; $('#sTrans').value = S.settings.transition; $('#sBar').checked = !!S.settings.bar;
      $('#addw').innerHTML = Object.entries(TYPES).map(([k, t]) => '<button data-add="' + esc(k) + '">+ ' + esc(t.label) + '</button>').join('');
      const tv = $('#tpl').value;
      $('#tpl').innerHTML = Object.entries(VS.templates).map(([k, t]) => '<option value="' + esc(k) + '">' + esc(t.name) + '</option>').join('');
      if (tv && VS.templates[tv]) $('#tpl').value = tv;
      $('#bSafety').hidden = !hasWeather();
      renderFonts();
      renderPages(); renderStage(); renderInsp(); loopInfo();
    }
    // --- standard fonts ---
    function renderFonts() {
      const F = S.settings.fonts;
      $('#fontList').innerHTML = F.map((f, i) => '<li style="font-family:\'' + esc(f) + '\', system-ui"><span>' + esc(f) + (f === S.settings.defaultFont ? ' <small>(default)</small>' : '') + '</span>' +
        (f !== S.settings.defaultFont ? '<button data-fdef="' + i + '" title="Use for new pages">Make default</button>' : '') + (F.length > 1 ? '<button data-fdel="' + i + '" title="Remove">✕</button>' : '') + '</li>').join('');
    }
    $('#fontList').addEventListener('click', e => {
      const F = S.settings.fonts, d = e.target.dataset;
      if (d.fdef != null) { snapshot(); S.settings.defaultFont = F[+d.fdef]; changed(true); }
      if (d.fdel != null) {
        const f = F[+d.fdel], inUse = S.pages.some(p => p.font === f || p.widgets.some(w => w.font === f));
        if (inUse) { status('“' + f + '” is used on a page or widget, so it was kept. Change those first.', 'warn'); return; }
        snapshot(); F.splice(+d.fdel, 1); if (S.settings.defaultFont === f) S.settings.defaultFont = F[0]; changed(true);
      }
    });
    function addFont() {
      const name = $('#fontAdd').value.trim().replace(/\s+/g, ' ');
      if (!name) return;
      if (!/^[A-Za-z0-9 ]{2,60}$/.test(name)) { status('Use the font’s name as Google Fonts shows it, e.g. Poppins', 'warn'); return; }
      if (S.settings.fonts.some(f => f.toLowerCase() === name.toLowerCase())) { $('#fontAdd').value = ''; return; }
      snapshot(); S.settings.fonts.push(name); VS.loadFonts([name]); $('#fontAdd').value = '';
      changed(true); status('Added ' + name + '. If it doesn’t look different, check the spelling on fonts.google.com.', 'ok');
    }
    $('#fontGo').onclick = addFont;
    $('#fontAdd').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addFont(); } });

    // --- inspector input ---
    $('#insp').addEventListener('input', e => {
      const sk = e.target.dataset.sch;
      if (sk) {
        const p = page(); snapshot();
        const sc = p.schedule = p.schedule || { on: false, days: [false, false, false, false, false, false, false], from: '', to: '', start: '', end: '' };
        if (sk === 'on') { sc.on = e.target.checked; changed(false); renderInsp(); return; }
        if (/^d\d$/.test(sk)) sc.days[+sk.slice(1)] = e.target.checked; else sc[sk] = e.target.value;
        changed(false);
        const n = $('#schNow'); if (n) n.textContent = VS.scheduleText(p) + ' · ' + (VS.pageActive(p, S) ? 'showing now' : 'not showing right now') + ' (venue time)';
        return;
      }
      const bk = e.target.dataset.bgwx;
      if (bk) {
        const p = page(); snapshot();
        const b = p.bgWx = p.bgWx || { on: false, metric: 'temp', source: 'public' };
        const el = e.target, v = el.type === 'checkbox' ? el.checked : el.value;
        b[bk] = v; changed(false);
        if (bk === 'on' || bk === 'metric' || bk === 'source') renderInsp();
        return;
      }
      const wk = e.target.dataset.wx;
      if (wk) {
        const p = page(); snapshot();
        const wr = p.weather = p.weather || { on: false, any: false };
        const el = e.target, v = el.type === 'checkbox' ? el.checked : el.value;
        if (wk === 'any') wr.any = v === 'any'; else wr[wk] = v;
        changed(false);
        if (wk === 'on' || wk === 'source') renderInsp(); else { const n = $('#wxNow'); if (n) n.textContent = 'Leave a rule blank to ignore it. ' + (VS.weatherOk(p) ? 'Passing now, or no weather data yet, so the page shows.' : 'Hidden by the weather right now.') + ' Uses the venue weather feed (updates every 10 minutes).'; }
        return;
      }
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
      // a field with a fifth item (w => boolean) only shows for some choices: redraw the panel when a select or tick box changes
      if (o.type && (e.target.tagName === 'SELECT' || e.target.type === 'checkbox')) { const d = TYPES[o.type]; if (d && d.fields.some(f => f[4])) renderInsp(); }
    });
    $('#insp').addEventListener('change', async e => {
      if (!e.target.dataset.img) return;
      const f = e.target.files[0], w = widget(); if (!f || !w) return;
      snapshot();
      const data = await shrink(f); if (!data) return;
      const id = uid(); S.assets[id] = { name: f.name, type: data.slice(5, data.indexOf(';')), data }; w.src = 'asset:' + id;
      changed(true);
    });
    $('#insp').addEventListener('click', e => {
      if (e.target.dataset.sw) {
        const inp = $('#insp input[data-k="' + e.target.dataset.swk + '"]');
        if (inp) { inp.value = e.target.dataset.sw; inp.dispatchEvent(new Event('input', { bubbles: true })); renderInsp(); }
        return;
      }
      if (e.target.dataset.pick) { sel = e.target.dataset.pick; render(); return; }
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
    $('#bAddPage').onclick = () => { snapshot(); S.pages.splice(cur + 1, 0, VS.page($('#tpl').value, S.pages.length, S.pages[cur] || S.pages[S.pages.length - 1])); cur = cur + 1; sel = null; changed(true); };
    $('#addw').addEventListener('click', e => {
      const t = e.target.dataset.add; if (!t || !page()) return;
      snapshot();
      const d = TYPES[t].defaults, dw = d.w || 12, dh = d.h || 6, w = VS.widget(t, d.x != null ? d.x : Math.floor((W - dw) / 2), d.y != null ? d.y : Math.floor((H - dh) / 2), dw, dh);
      page().widgets.push(w); sel = w.id; changed(true);
    });
    $('#sBase').oninput = e => { snapshot(); S.settings.base = Math.max(2, +e.target.value || 10); changed(false); if ($('#insp').dataset.mode === 'p') renderInsp(); };
    $('#sTrans').onchange = e => { snapshot(); S.settings.transition = e.target.value; changed(false); };
    $('#sBar').onchange = e => { snapshot(); S.settings.bar = e.target.checked; changed(false); };
    $('#bUndo').onclick = undo;
    function undo() { const h = hist.pop(); if (!h) return; setS(VS.normalise(JSON.parse(h))); VS.loadFonts(S.settings.fonts); VS.restartProviders(); cur = Math.min(cur, S.pages.length - 1); sel = null; histT = 0; changed(true); }

    // --- drag & resize on stage ---
    let drag = null;
    stage.addEventListener('pointerdown', e => {
      const el = e.target.closest('.w');
      if (!el) { if (sel) { sel = null; renderStage(); renderInsp(); renderPages(); } return; }
      const w = page().widgets.find(x => x.id === el.dataset.id); if (!w) return;
      e.preventDefault();
      if (sel !== w.id) { sel = w.id; renderStage(); renderInsp(); renderPages(); }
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
      drag.node.style.cssText = VS.posCSS(w);
    });
    const endDrag = () => { const m = drag && drag.moved; drag = null; if (m) changed(true); };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
      if (e.key === 'Escape' && sel && !document.querySelector('dialog[open]')) { if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) document.activeElement.blur(); sel = null; render(); return; }
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      const w = widget(); if (!w) return;
      const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (m) { e.preventDefault(); snapshot(); w.x += m[0]; w.y += m[1]; clampW(w); changed(true); }
      if (e.key === 'Delete' || e.key === 'Backspace') { snapshot(); page().widgets.splice(page().widgets.indexOf(w), 1); sel = null; changed(true); }
    });
    new ResizeObserver(() => fit(frame, stage)).observe(frame);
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
      $('#locNow').textContent = S.venue.lat != null && S.venue.lat !== '' ? 'Using: ' + (S.venue.place || (S.venue.lat + ', ' + S.venue.lon)) : 'No weather location set yet.';
      $('#omKey').value = VS.ctx().addonSettings('weather').openMeteoKey || '';
      $('#locRes').innerHTML = ''; $('#testRes').innerHTML = '';
      dlg.showModal();
    };
    fv.addEventListener('input', e => {
      if (e.target.id === 'omKey') { snapshot(); VS.ctx().addonSettings('weather').openMeteoKey = e.target.value.trim(); VS.restartProviders(); changed(false); return; }
      if (!e.target.name || !(e.target.name in S.venue)) return;
      snapshot(); S.venue[e.target.name] = e.target.value.trim(); S.venue.sample = false;
      if (e.target.name === 'proxy') VS.restartProviders();
      changed(false); $('#venueLabel').textContent = S.venue.name;
    });
    async function locSearch() {
      const q = $('#locQ').value.trim(); if (!q || !window.LiveData) return;
      $('#locRes').innerHTML = '<li>Searching…</li>';
      try {
        const r = await LiveData.searchPlace(q);
        $('#locRes').innerHTML = r.length ? r.map(x => { const nm = x.name + ', ' + x.state + (x.postcode ? ' ' + x.postcode : ''); return '<li><button type="button" data-lat="' + x.lat + '" data-lon="' + x.lon + '" data-nm="' + esc(nm) + '">' + esc(nm) + '</button></li>'; }).join('') : '<li>No places found.</li>';
      } catch (err) { $('#locRes').innerHTML = '<li>Could not search (' + esc(err.message) + ').</li>'; }
    }
    $('#locGo').onclick = locSearch;
    $('#locQ').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); locSearch(); } });
    $('#locRes').addEventListener('click', e => {
      const b = e.target.closest('[data-lat]'); if (!b) return;
      snapshot(); S.venue.lat = +b.dataset.lat; S.venue.lon = +b.dataset.lon; S.venue.place = b.dataset.nm; delete S.venue.geohash;
      $('#locNow').textContent = 'Using: ' + S.venue.place;
      VS.restartProviders(); changed(false);
    });
    $('#bTest').onclick = async () => {
      $('#testRes').innerHTML = '<li>Testing…</li>';
      const r = await LiveData.test(VS.ctx().proxy);
      $('#testRes').innerHTML = r.map(([n, ok, m]) => '<li class="' + (ok ? 'ok' : 'bad') + '">' + (ok ? '✓ ' : '✕ ') + esc(n) + ': ' + esc(m) + '</li>').join('');
    };
    // --- safety levels ---
    const dS = $('#dSafety'), SEV = ['Info', 'Take care', 'Caution', 'Danger'];
    const R = safetyRules;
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
    $('#sReset').onclick = () => { snapshot(); VS.ctx().addonSettings('weather').safety = JSON.parse(JSON.stringify(LiveData.DEFAULT_SAFETY)); changed(false); renderSafety(); };

    // --- backups ---
    async function renderBackups() {
      const list = (await VS.store.get('backups')) || [];
      $('#bkList').innerHTML = list.length ? list.map((b, k) => '<li><span>' + esc(new Date(b.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })) + ' · ' + esc(b.label) + ' · ' + b.pages + ' pages' + (b.files ? ' · ' + b.files + ' image' + (b.files === 1 ? '' : 's') : '') + '</span><button type="button" data-bk="' + k + '">Restore</button></li>').join('') : '<li class="hint">No backups yet. One is made every time you save.</li>';
    }
    async function restore(cfg, what) {
      snapshot();
      await VS.loadAddons(cfg.addons); // add-ons are restored from their URLs
      setS(VS.normalise(JSON.parse(JSON.stringify(cfg)))); VS.loadFonts(S.settings.fonts); VS.restartProviders();
      cur = 0; sel = null; changed(true);
      status('Restored ' + what + '. Press Save to show it on screen.', 'warn');
      dlg.close();
    }
    $('#bkList').addEventListener('click', async e => {
      const k = e.target.dataset.bk; if (k == null) return;
      const list = (await VS.store.get('backups')) || [];
      if (list[k]) restore(list[k].backup ? VS.unpackBackup(list[k].backup) : list[k].cfg, 'the backup from ' + new Date(list[k].at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }));
    });
    $('#bExport').onclick = () => VS.downloadBackup(S);
    $('#fImport').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        const c = VS.unpackBackup(JSON.parse(await f.text()));
        if (!Array.isArray(c.pages)) throw new Error('no pages');
        await VS.addBackup(S, 'Before restoring ' + f.name);
        await restore(c, f.name);
      } catch (err) { status('That file isn\'t a Roundabout backup', 'bad'); }
    };

    // --- save ---
    $('#bPublish').onclick = async () => {
      clearTimeout(draftT);
      S.saved = Date.now();
      S.assets = VS.usedAssets(S);
      try {
        await VS.store.set('config', S);
        await VS.addBackup(S, 'Saved');
        await VS.store.del('draft');
        dirty = false;
        if (VS.chan) VS.chan.postMessage('saved');
        status('Saved. Screens open in this browser update straight away.', 'ok');
      } catch (e) { status('Could not save: ' + e.message + '. Download a backup to be safe.', 'bad'); }
    };
    window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

    async function open() {
      const d = await VS.store.get('draft');
      if (d && d.cfg && (d.base || 0) === (S.saved || 0)) { await VS.loadAddons(d.cfg.addons); setS(VS.normalise(d.cfg)); VS.restartProviders(); dirty = true; status('Unsaved changes restored', 'warn'); }
      cur = Math.min(cur, S.pages.length - 1); render();
    }
    // --- add-ons ---
    const dA = $('#dAddons');
    function renderAddons() {
      const rows = [];
      for (const a of Object.values(VS.addons).filter(a => a.builtin)) rows.push('<li><div><b>' + esc(a.name) + '</b> <small>v' + esc(a.version) + ' · built in</small><span class="hint">' + esc(provides(a.id)) + '</span></div></li>');
      S.addons.forEach((x, k) => {
        const st = VS.status[x.url] || (x.on === false ? 'off' : 'not loaded');
        const a = Object.values(VS.addons).find(y => y.url === x.url);
        rows.push('<li><div><b>' + esc(a ? a.name : x.url) + '</b> <small>' + (a ? 'v' + esc(a.version) + ' · ' : '') + '<span class="' + (st === 'ok' ? 'ok' : /error/.test(st) ? 'bad' : '') + '">' + esc(st === 'ok' ? 'loaded' : st) + '</span></small>' +
          '<span class="hint url">' + esc(x.url) + '</span>' + (a ? '<span class="hint">' + esc(provides(a.id)) + '</span>' : '') + '</div>' +
          '<label class="row">On<input type="checkbox" data-adon="' + k + '"' + (x.on !== false ? ' checked' : '') + '></label><button type="button" data-addel="' + k + '" class="danger">Remove</button></li>');
      });
      $('#adList').innerHTML = rows.join('');
    }
    function provides(id) {
      const w = Object.values(VS.widgets).filter(x => x.addon === id).map(x => x.label);
      const t = Object.values(VS.templates).filter(x => x.addon === id).map(x => x.name);
      return [w.length && 'Widgets: ' + w.join(', '), t.length && 'Pages: ' + t.join(', ')].filter(Boolean).join(' · ');
    }
    $('#bAddons').onclick = () => { renderAddons(); $('#adMsg').textContent = ''; dA.showModal(); };
    async function addAddon() {
      const url = $('#adUrl').value.trim(); if (!url) return;
      if (S.addons.some(x => x.url === url)) { $('#adMsg').textContent = 'That add-on is already in the list.'; return; }
      $('#adMsg').textContent = 'Loading…';
      const st = await VS.loadAddon(url);
      snapshot(); S.addons.push({ url, on: true });
      setS(VS.normalise(S)); VS.startProviders();
      $('#adMsg').textContent = st === 'ok' ? 'Added. Press Save to use it on screens.' : 'Added, but it ' + st.replace(/^error: /, '') + '. Check the address.';
      $('#adUrl').value = '';
      changed(true); renderAddons();
    }
    $('#adAdd').onclick = addAddon;
    $('#adUrl').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addAddon(); } });
    $('#adList').addEventListener('change', e => {
      const k = e.target.dataset.adon; if (k == null) return;
      snapshot(); S.addons[+k].on = e.target.checked; changed(false);
      $('#adMsg').textContent = 'Saved screens load the change. Reload the screen maker to see it here.';
    });
    $('#adList').addEventListener('click', e => {
      const k = e.target.dataset.addel; if (k == null) return;
      snapshot(); S.addons.splice(+k, 1); changed(true); renderAddons();
      $('#adMsg').textContent = 'Removed. Widgets that used it will show “missing add-on” until you delete them.';
    });

    setInterval(() => VS.tick(stage), 1000);
    VS.subscribe(() => { if (!drag) renderStage(); });
    return { open };
  })();

  Editor.open();
})();
