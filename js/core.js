/* Roundabout core — shared by the screen (index.html) and the controller (editor.html).
   Knows nothing about particular widgets: everything on a page comes from add-ons,
   including the built-in ones in addons/. See ADDONS.md for the add-on API. */
(function () {
  'use strict';
  const API_VERSION = 1;
  const COLS = 48, ROWS = 27;            // layout grid
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const clone = o => JSON.parse(JSON.stringify(o));
  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  // ---------------- add-on registry ----------------
  const addons = {};        // id -> add-on definition (+ url, builtin)
  const widgets = {};       // widget type -> { ...def, addon }
  const templates = {};     // page template key -> { name, make(ctx), addon }
  const providers = {};     // data id -> { every, fetch, addon }
  const status = {};        // url -> 'loading' | 'ok' | 'error: ...'

  function addon(def) {
    if (!def || !def.id) { console.warn('Venue Scroller: add-on without id ignored'); return; }
    const script = document.currentScript;
    const url = script && script.dataset.addonUrl || null;
    const a = Object.assign({ name: def.id, version: '0', builtin: !!(script && script.dataset.builtin) }, def, { url });
    addons[a.id] = a;
    for (const [type, w] of Object.entries(def.widgets || {})) widgets[type] = Object.assign({ label: type, defaults: { w: 12, h: 6 }, fields: [] }, w, { type, addon: a.id });
    for (const [key, t] of Object.entries(def.templates || {})) templates[key] = Object.assign({ name: key }, t, { addon: a.id });
    if (def.data) providers[def.data.id || a.id] = Object.assign({ every: 600 }, def.data, { addon: a.id });
    if (def.css) { const st = document.createElement('style'); st.dataset.addon = a.id; st.textContent = def.css; document.head.appendChild(st); }
    if (url) status[url] = 'ok';
  }

  // load an add-on script by URL (absolute, or relative to this site)
  function loadAddon(url) {
    if (status[url] === 'ok' || status[url] === 'loading') return Promise.resolve(status[url]);
    status[url] = 'loading';
    return new Promise(res => {
      const s = document.createElement('script');
      s.src = url; s.async = false; s.dataset.addonUrl = url;
      s.onload = () => { if (status[url] === 'loading') status[url] = 'error: the script loaded but registered no add-on'; res(status[url]); };
      s.onerror = () => { status[url] = 'error: could not load'; res(status[url]); };
      document.head.appendChild(s);
    });
  }
  async function loadAddons(list) { for (const a of list || []) if (a.on !== false && a.url) await loadAddon(a.url); }

  // ---------------- shared data (from add-on data providers) ----------------
  const data = {}, subs = new Set(), timers = {};
  function setData(id, v) { data[id] = v; subs.forEach(f => { try { f(id, v); } catch (e) { console.error(e); } }); }
  // A provider only polls while some widget in the setup reads its data (or it says `always`, like weather,
  // which page rules and {temp} also read). Fresh results are kept in localStorage, so a reload, a Save or a
  // second tab in this browser reuses them instead of fetching again; other tabs get new data via the storage event.
  const DKEY = 'vs-d-';
  function needed(id, p) {
    if (p.always) return true;
    return !!S && S.pages.some(pg => pg.widgets.some(w => {
      const d = widgets[w.type]; if (!d) return false;
      try { return (typeof d.uses === 'function' ? d.uses(w) : d.uses || []).includes(id); } catch (e) { return false; }
    }));
  }
  const provSig = (id, p) => { const v = (S && S.venue) || {}; try { return JSON.stringify([v.lat, v.lon, v.proxy || '', (window.VS_CONFIG && window.VS_CONFIG.sharedProxy) || '', p.sig ? p.sig(ctx()) : '']); } catch (e) { return ''; } };
  function startProviders() {
    for (const [id, p] of Object.entries(providers)) {
      if (timers[id]) continue;
      const every = Math.max(30, +p.every || 600) * 1000;
      const run = async () => {
        if (!needed(id, p)) return;
        const sig = provSig(id, p), cached = p.cache === false ? null : ls.get(DKEY + id);
        if (cached && cached.sig === sig && cached.v !== undefined) {
          if (data[id] === undefined) setData(id, cached.v); // show the last reading straight away, even if it's due a refresh
          if (Date.now() - cached.at < every * 0.9) return;
        }
        try {
          const v = await p.fetch(ctx());
          if (v !== undefined) { setData(id, v); if (p.cache !== false) ls.set(DKEY + id, { at: Date.now(), sig, v }); }
        } catch (e) { console.warn('Data "' + id + '" failed:', e); }
      };
      run(); timers[id] = setInterval(run, every);
    }
  }
  window.addEventListener('storage', e => {
    if (!e.key || e.key.indexOf(DKEY) !== 0 || !e.newValue) return;
    const id = e.key.slice(DKEY.length), p = providers[id]; if (!p || p.cache === false) return;
    try { const c = JSON.parse(e.newValue); if (c && c.sig === provSig(id, p) && c.v !== undefined) setData(id, c.v); } catch (er) {}
  });
  function restartProviders() { Object.values(timers).forEach(clearInterval); for (const k in timers) delete timers[k]; startProviders(); }

  // ---------------- config ----------------
  let S = null;
  const PAL = [
    { bg: '#0f3b3a', ink: '#f4efe6', accent: '#ff6b3d', font: 'Archivo' },
    { bg: '#f4efe6', ink: '#14211f', accent: '#d9481c', font: 'Archivo' },
    { bg: '#14211f', ink: '#ffffff', accent: '#ffcf3d', font: 'Space Grotesk' },
    { bg: '#ff6b3d', ink: '#ffffff', accent: '#14211f', font: 'Bebas Neue' }
  ];
  function widget(type, x, y, w, h, props) {
    const d = widgets[type] ? clone(widgets[type].defaults) : {};
    return Object.assign({ id: uid(), type }, d, { x, y, w, h }, props || {});
  }
  // `base` (optional) is an existing page: the new page takes its colours instead of the built-in palette
  function page(key, i, base) {
    const p = Object.assign({ id: uid(), name: 'New page', mult: 1, enabled: true, widgets: [] }, PAL[(i || 0) % PAL.length]);
    if (base) for (const k of ['bg', 'ink', 'accent']) if (base[k]) p[k] = base[k];
    if (S && S.settings && S.settings.defaultFont) p.font = S.settings.defaultFont; // new pages use the standard font
    const t = templates[key];
    if (t) { p.name = t.name; p.widgets = (t.make(widget) || []).filter(Boolean); }
    return p;
  }
  function sample() {
    const keys = ['welcome', 'weather', 'schedule', 'wifi'].filter(k => templates[k]);
    return {
      v: 2, saved: 0,
      venue: { sample: true, name: 'Harbourside Hall', address: '12 Wharf Road', city: 'Pyrmont NSW', phone: '02 9000 0000', website: 'harbourside.example', wifiName: 'Harbourside-Guest', wifiPass: 'welcome2026', tz: 'Australia/Sydney', lat: -33.87, lon: 151.19, place: 'Pyrmont, New South Wales', proxy: '' },
      settings: { base: 12, transition: 'fade', bar: true },
      addons: [],
      addonSettings: {},
      assets: {},
      pages: keys.map((k, i) => page(k, [0, 2, 1, 3][i]))
    };
  }
  function normalise(c) {
    if (!c || !Array.isArray(c.pages)) return sample();
    c.venue = Object.assign({}, sample().venue, { sample: false }, c.venue);
    c.settings = Object.assign({ base: 12, transition: 'fade', bar: true }, c.settings);
    if (!Array.isArray(c.settings.fonts) || !c.settings.fonts.length) c.settings.fonts = BUILTIN_FONTS.slice();
    if (!c.settings.defaultFont) c.settings.defaultFont = c.settings.fonts[0];
    c.addons = Array.isArray(c.addons) ? c.addons.filter(a => a && a.url) : [];
    c.addonSettings = c.addonSettings && typeof c.addonSettings === 'object' ? c.addonSettings : {};
    c.assets = c.assets && typeof c.assets === 'object' ? c.assets : {};
    c.pages.forEach(p => {
      p.id = p.id || uid(); p.mult = +p.mult || 1; if (p.enabled == null) p.enabled = true;
      p.widgets = (p.widgets || []).map(w => Object.assign({}, widgets[w.type] ? clone(widgets[w.type].defaults) : {}, w, { id: w.id || uid() }));
      // older setups kept images inside the widget: move them into the files list
      p.widgets.forEach(w => { if (/^data:image\//.test(w.src || '')) { const id = uid(); c.assets[id] = { name: 'image', type: w.src.slice(5, w.src.indexOf(';')), data: w.src }; w.src = 'asset:' + id; } });
    });
    for (const a of Object.values(addons)) if (a.normalise) { try { a.normalise(c, ctxFor(c)); } catch (e) { console.error(e); } }
    return c;
  }

  // ---------------- fonts ----------------
  // the four built-in fonts are loaded by the page; any other Google Font named in Fonts is loaded here
  const BUILTIN_FONTS = ['Archivo', 'Bebas Neue', 'DM Serif Display', 'Space Grotesk'];
  const loadedFonts = new Set(BUILTIN_FONTS);
  function loadFonts(list) {
    for (const f of list || []) {
      const name = String(f || '').trim();
      if (!name || loadedFonts.has(name) || !/^[A-Za-z0-9 ]{2,60}$/.test(name)) continue;
      loadedFonts.add(name);
      const l = document.createElement('link'); l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name).replace(/%20/g, '+') + '&display=swap';
      document.head.appendChild(l);
    }
  }

  // ---------------- storage (IndexedDB, falls back to localStorage) ----------------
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
      async set(k, v) { try { await tx('readwrite', o => o.put(clone(v), k)); } catch (e) { ls.set('vs-' + k, v); } },
      async del(k) { try { await tx('readwrite', o => o.delete(k)); } catch (e) { ls.del('vs-' + k); } }
    };
  })();
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('venue-scroller') : null;

  // Load the saved setup plus the URL add-ons it lists, then normalise with every add-on present.
  async function boot() {
    const raw = (await store.get('config')) || ls.get('vs-local');
    await loadAddons(raw && raw.addons);
    S = normalise(raw ? clone(raw) : sample());
    loadFonts(S.settings.fonts);
    startProviders();
    return S;
  }

  // ---------------- backups ----------------
  // A backup is the setup only: pages, widgets, timing, venue details, add-on list and settings,
  // and the files you added (images). Looked-up data is never included. Add-on code isn't either:
  // add-ons are listed by URL and loaded again from there when a backup is restored.
  const MAX_BACKUPS = 20;
  function usedAssets(cfg) {
    const used = new Set(), out = {};
    cfg.pages.forEach(p => p.widgets.forEach(w => Object.values(w).forEach(v => { const m = /^asset:(.+)$/.exec(typeof v === 'string' ? v : ''); if (m) used.add(m[1]); })));
    for (const id of used) if (cfg.assets[id]) out[id] = cfg.assets[id];
    return out;
  }
  function packBackup(cfg) {
    const config = clone(cfg); delete config.assets;
    return { app: 'venue-scroller', kind: 'backup', version: 3, exported: new Date().toISOString(), config, files: usedAssets(cfg) };
  }
  function unpackBackup(b) {
    if (b && b.kind === 'backup' && b.config) return Object.assign({}, b.config, { assets: b.files || {} });
    if (b && Array.isArray(b.pages)) return b; // older backup files
    throw new Error('not a backup');
  }
  async function addBackup(cfg, label) {
    const list = (await store.get('backups')) || [];
    list.unshift({ at: Date.now(), label, pages: cfg.pages.length, files: Object.keys(usedAssets(cfg)).length, addons: (cfg.addons || []).length, backup: packBackup(cfg) });
    await store.set('backups', list.slice(0, MAX_BACKUPS));
  }
  function downloadBackup(cfg) {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = 'venue-scroller-backup-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    const blob = new Blob([JSON.stringify(packBackup(cfg), null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------------- helpers given to add-ons (ctx) ----------------
  const tz = v => { try { if (v && v.tz) { Intl.DateTimeFormat([], { timeZone: v.tz }); return v.tz; } } catch (e) {} return undefined; };
  function ctxFor(cfg) {
    const v = (cfg && cfg.venue) || {};
    const fmtTime = (d, secs, h24) => d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', second: secs ? '2-digit' : undefined, hour12: !h24, timeZone: tz(v) }).replace(/\s?([ap])\.?m\.?/i, (m, a) => ' ' + a.toLowerCase() + 'm');
    const fmtDate = (d, f) => d.toLocaleDateString('en-AU', f === 'short' ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz(v) } : f === 'weekday' ? { weekday: 'long', timeZone: tz(v) } : { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz(v) });
    const c = {
      api: API_VERSION, venue: v, settings: (cfg && cfg.settings) || {},
      sharedProxy: (window.VS_CONFIG && window.VS_CONFIG.sharedProxy) || '',
      // the data worker to use: the venue's own if set, otherwise the shared one
      proxy: v.proxy || (window.VS_CONFIG && window.VS_CONFIG.sharedProxy) || '',
      esc, uid, fmtTime, fmtDate,
      // the weather station already entered somewhere in this setup (first station widget, else first page weather rule): { id, key }.
      // A station widget or page rule with a blank ID and key uses this one, so it only has to be typed once.
      wxGradient,
      station: () => {
        const pick = (id, key) => { id = String(id || '').trim(); return id ? { id, key: String(key || '').trim() } : null; };
        let f = null;
        for (const pg of ((cfg && cfg.pages) || [])) for (const w of (pg.widgets || [])) { if ((w.type === 'cwStation' || (w.type === 'weather' && w.source === 'Weather station')) && !f) f = pick(w.stationId, w.apiKey); }
        for (const pg of ((cfg && cfg.pages) || [])) { const r = pg.weather; if (!f && r && r.source === 'station') f = pick(r.stationId, r.stationKey); }
        for (const pg of ((cfg && cfg.pages) || [])) { const r = pg.bgWx; if (!f && r && r.source === 'station') f = pick(r.stationId, r.stationKey); }
        return f || { id: '', key: '' };
      },
      // shared data published by data add-ons, e.g. ctx.data('weather')
      data: id => data[id],
      setData,
      // per-add-on settings saved in the setup (and backups)
      addonSettings: id => { if (!cfg) return {}; cfg.addonSettings[id] = cfg.addonSettings[id] || {}; return cfg.addonSettings[id]; },
      // turn an image field value into a usable URL (only images that were added to the setup)
      asset: src => { const m = /^asset:(.+)$/.exec(src || ''); const a = m && cfg ? cfg.assets[m[1]] : null; const u = a ? a.data : ''; return /^data:image\//.test(u) ? u : ''; },
      fill(str) {
        const now = new Date();
        const base = { name: v.name, address: v.address, city: v.city, phone: v.phone, website: v.website, wifi: v.wifiName, password: v.wifiPass, date: fmtDate(now, 'long'), time: fmtTime(now) };
        return String(str || '').replace(/\{(\w+)\}/g, (m, k) => {
          if (k in base) return base[k] || '';
          for (const a of Object.values(addons)) if (a.vars && a.vars[k]) { try { return String(a.vars[k](c)); } catch (e) { return ''; } }
          return m;
        });
      }
    };
    return c;
  }
  const ctx = () => ctxFor(S);

  // ---------------- page schedules ----------------
  // page.schedule = { on, days: [Sun..Sat booleans], from: 'HH:MM', to: 'HH:MM', start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' }
  // Times are the venue's local time. A from/to that crosses midnight (22:00–02:00) works.
  function venueNow(v) {
    const parts = {};
    try { new Intl.DateTimeFormat('en-CA', { timeZone: tz(v), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date()).forEach(p => { parts[p.type] = p.value; }); } catch (e) {}
    const d = new Date();
    return {
      date: parts.year ? parts.year + '-' + parts.month + '-' + parts.day : d.toISOString().slice(0, 10),
      mins: parts.hour ? (+parts.hour % 24) * 60 + +parts.minute : d.getHours() * 60 + d.getMinutes(),
      dow: parts.weekday ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday) : d.getDay()
    };
  }
  const toMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  // page.weather = { on, any, source ('public' or 'station'), stationId, stationKey, rainNow, rainDay, rainSoon, above, below, uv, wind }: show only when these hold (blank = not used)
  const WX_RULES = [
    ['rainNow', 'It is raining now', 'chk'], ['rainDay', 'Chance of rain today is at least (%)', 'num'], ['rainSoon', 'Chance of rain in the next 3 hours is at least (%)', 'num'],
    ['above', 'Temperature is at or above (°C)', 'num'], ['below', 'Temperature is at or below (°C)', 'num'], ['uv', 'UV index is at or above', 'num'], ['wind', 'Wind is at or above (km/h)', 'num']
  ];
  // Weather station source (page.weather.source === 'station'): the Weather Underground station reading, fetched through the data worker
  // and shared by every page that uses the same station + key. Refreshed at most every 2 minutes.
  const pws = {};
  function stationReading(r) {
    let id = String(r.stationId || '').trim().toUpperCase(), key = String(r.stationKey || '').trim();
    if (!id) { const sd = ctx().station(); id = String(sd.id || '').toUpperCase(); key = key || sd.key; }
    if (!id) return null;
    const base = String((ctx().proxy) || '').replace(/\/+$/, ''), c = pws[id + '|' + key] || (pws[id + '|' + key] = { at: 0, busy: false, d: null });
    if (base && !c.busy && Date.now() - c.at > 12e4) {
      c.busy = true; c.at = Date.now();
      fetch(base + '/pws/current?stationId=' + encodeURIComponent(id), { headers: key ? { 'X-PWS-Key': key } : {} })
        .then(x => x.ok ? x.json() : null).then(j => { if (j && typeof j === 'object') c.d = j; }).catch(() => {}).then(() => { c.busy = false; });
    }
    return c.d;
  }
  // ---- weather colour gradients: a page background (or the weather widget's) coloured by a weather value ----
  // ramps run low → high across the metric's min..max; positions are 0..1
  const WG = {
    temp: { label: 'Temperature (°C)', min: 0, max: 38, stops: [[0, [24, 52, 120]], [.26, [28, 96, 168]], [.45, [30, 136, 150]], [.58, [58, 150, 80]], [.71, [214, 160, 40]], [.84, [226, 108, 36]], [1, [190, 40, 34]]] },
    wind: { label: 'Wind speed (km/h)', min: 0, max: 60, stops: [[0, [30, 120, 150]], [.3, [48, 150, 90]], [.55, [214, 160, 40]], [.8, [226, 108, 36]], [1, [190, 40, 34]]] },
    humidity: { label: 'Humidity (%)', min: 20, max: 100, stops: [[0, [190, 140, 60]], [.35, [58, 150, 120]], [.7, [28, 110, 175]], [1, [20, 52, 130]]] },
    uv: { label: 'UV index', min: 0, max: 12, stops: [[0, [48, 150, 70]], [.25, [200, 190, 40]], [.5, [226, 140, 36]], [.75, [200, 46, 34]], [1, [128, 62, 150]]] },
    rain: { label: 'Chance of rain (%)', min: 0, max: 100, stops: [[0, [90, 104, 120]], [.4, [50, 100, 160]], [1, [20, 48, 120]]] }
  };
  function wgColour(m, f, lift) {
    const st = WG[m].stops; f = Math.max(0, Math.min(1, f));
    for (let i = 1; i < st.length; i++) if (f <= st[i][0]) {
      const a = st[i - 1], b = st[i], t = (f - a[0]) / (b[0] - a[0]);
      return 'rgb(' + [0, 1, 2].map(k => Math.min(255, Math.round((a[1][k] + (b[1][k] - a[1][k]) * t) * (1 + (lift || 0))))).join(',') + ')';
    }
  }
  // a 3-stop gradient for `value` on metric `m`; min/max override the defaults (blank = default). null when there is no value.
  function wxGradient(m, value, min, max) {
    const d = WG[m]; if (!d || value == null || !isFinite(value)) return null;
    const lo = min === '' || min == null || isNaN(+min) ? d.min : +min, hi = max === '' || max == null || isNaN(+max) ? d.max : +max, span = (hi - lo) || 1, f = (value - lo) / span, k = .08 * (hi > lo ? 1 : -1);
    return 'linear-gradient(165deg,' + wgColour(m, f - k, -.25) + ' 0%,' + wgColour(m, f, 0) + ' 55%,' + wgColour(m, f + k * 1.5, .12) + ' 130%)';
  }
  // page.bgWx = { on, metric, source ('public'|'station'), stationId, stationKey, min, max }: the page background follows a weather value
  function bgWxValue(r) {
    const got = v => v != null && isFinite(v);
    if (r.source === 'station') {
      const s = stationReading(r); if (!s) return null;
      const v = { temp: s.tempC, wind: s.windKmh, humidity: s.humidity, uv: s.uv, rain: null }[r.metric];
      return got(v) ? v : null;
    }
    const d = data.weather, w = d && d.wx, y = d && d.day; if (!w) return null;
    const v = { temp: w.temp, wind: w.wind && w.wind.speed_kilometre, humidity: w.humidity, uv: w.uv, rain: y && y.rain && y.rain.chance }[r.metric];
    return got(v) ? v : null;
  }
  function pageBg(p) {
    const r = p.bgWx; if (!r || !r.on) return p.bg;
    return wxGradient(r.metric || 'temp', bgWxValue(r), r.min, r.max) || p.bg;   // no reading yet: the plain colour
  }
  function weatherState(p) {
    const r = p.weather; if (!r || !r.on) return null;
    const num = v => v === '' || v == null || isNaN(+v) ? null : +v, got = v => v != null && isFinite(v);
    if (r.source === 'station') {   // the station only measures now: rain chance rules are ignored
      const s = stationReading(r), t = []; if (!s) return t;
      if (r.rainNow && got(s.rainRateMmh)) t.push(s.rainRateMmh > 0);
      const ab = num(r.above); if (ab != null && got(s.tempC)) t.push(s.tempC >= ab);
      const be = num(r.below); if (be != null && got(s.tempC)) t.push(s.tempC <= be);
      const uv = num(r.uv); if (uv != null && got(s.uv)) t.push(s.uv >= uv);
      const wi = num(r.wind); if (wi != null && got(s.windKmh)) t.push(s.windKmh >= wi);
      return t;
    }
    const d = data.weather, w = d && d.wx, y = d && d.day;
    const t = [];
    if (r.rainNow && w && got(w.precip)) t.push(w.precip > 0);
    const rd = num(r.rainDay); if (rd != null && y && y.rain && got(y.rain.chance)) t.push(y.rain.chance >= rd);
    const rs = num(r.rainSoon); if (rs != null && y && y.rain && got(y.rain.soon)) t.push(y.rain.soon >= rs);
    const ab = num(r.above); if (ab != null && w && got(w.temp)) t.push(w.temp >= ab);
    const be = num(r.below); if (be != null && w && got(w.temp)) t.push(w.temp <= be);
    const uv = num(r.uv); if (uv != null && w && got(w.uv)) t.push(w.uv >= uv);
    const wi = num(r.wind); if (wi != null && w && w.wind && got(w.wind.speed_kilometre)) t.push(w.wind.speed_kilometre >= wi);
    return t; // [] = nothing to judge yet
  }
  function weatherOk(p) {
    const t = weatherState(p);
    if (!t || !t.length) return true; // no rules, or no weather data yet: show the page
    return p.weather.any ? t.some(Boolean) : t.every(Boolean);
  }
  function pageActive(p, cfg) {
    if (!weatherOk(p)) return false;
    const s = p.schedule;
    if (!s || !s.on) return true;
    const n = venueNow((cfg || S || {}).venue);
    if (s.start && n.date < s.start) return false;
    if (s.end && n.date > s.end) return false;
    const f = toMin(s.from), t = toMin(s.to);
    let day = n.dow;
    if (f != null && t != null && f > t && n.mins < t) day = (day + 6) % 7; // after midnight: belongs to yesterday's slot
    if (Array.isArray(s.days) && s.days.some(Boolean) && !s.days[day]) return false;
    if (f == null || t == null || f === t) return true;
    return f < t ? n.mins >= f && n.mins < t : n.mins >= f || n.mins < t;
  }
  function scheduleText(p) {
    const s = p.schedule; if (!s || !s.on) return '';
    const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], on = (s.days || []).map((x, i) => x ? i : -1).filter(i => i >= 0);
    let days = '';
    if (on.length && on.length < 7) days = on.join() === '1,2,3,4,5' ? 'Mon–Fri' : on.join() === '0,6' ? 'Weekends' : on.map(i => D[i]).join(' ');
    const hm = t => { const m = toMin(t); if (m == null) return ''; const h = Math.floor(m / 60), mm = m % 60; return ((h + 11) % 12 + 1) + (mm ? ':' + String(mm).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm'); };
    const time = toMin(s.from) != null && toMin(s.to) != null && s.from !== s.to ? hm(s.from) + '–' + hm(s.to) : '';
    const dates = s.start || s.end ? (s.start || '…') + ' to ' + (s.end || '…') : '';
    return [days, time, dates].filter(Boolean).join(', ') || 'Scheduled';
  }

  // ---------------- take-overs ----------------
  // a widget can ask for its page to stay on screen (e.g. a countdown close to zero): def.takeover(w, ctx) -> true
  // How a take-over shows: 'Full screen' (default) holds the page; 'Picture-in-picture' and 'Ticker' keep the loop running
  // and overlay just that widget. Widgets choose with a `takeStyle` field.
  const TAKE_STYLES = ['Full screen', 'Picture-in-picture', 'Ticker'];
  const takeMode = w => w.takeStyle === TAKE_STYLES[1] ? 'pip' : w.takeStyle === TAKE_STYLES[2] ? 'ticker' : 'full';
  function takeScan(cfg, want) {
    const c = ctx(), out = [];
    for (const p of (cfg || S).pages) {
      if (!p.enabled || !pageActive(p, cfg)) continue;
      for (const w of p.widgets || []) {
        const d = widgets[w.type], m = takeMode(w);
        if (d && d.takeover && (want === 'full' ? m === 'full' : m !== 'full')) { try { if (d.takeover(w, c)) { out.push({ page: p, w, mode: m }); if (want === 'full') return out; } } catch (e) {} }
      }
    }
    return out;
  }
  function takeover(cfg) { const r = takeScan(cfg, 'full'); return r.length ? r[0].page : null; }
  // widgets whose take-over is active but should only overlay the loop: [{page, w, mode: 'pip'|'ticker'}]
  function overlays(cfg) { return takeScan(cfg, 'overlay'); }

  // ---------------- rendering ----------------
  const pct = (v, n) => +(v / n * 100).toFixed(4) + '%';
  const posCSS = w => 'left:' + pct(w.x, COLS) + ';top:' + pct(w.y, ROWS) + ';width:' + pct(w.w, COLS) + ';height:' + pct(w.h, ROWS);
  function inner(w, p, c) {
    const def = widgets[w.type];
    if (!def) return '<div class="missing">Missing add-on for “' + esc(w.type) + '”</div>';
    try { return def.render(w, c, p) || ''; } catch (e) { console.error(e); return '<div class="missing">' + esc(def.label) + ' failed: ' + esc(e.message) + '</div>'; }
  }
  const fontCSS = w => w.font && w.font !== 'Page font' ? ';font-family:\'' + esc(w.font) + '\', system-ui, sans-serif' : '';
  function pageHTML(p) { const c = ctx(); return (p.widgets || []).map(w => '<div class="w w-' + esc(w.type) + '" data-id="' + esc(w.id) + '" style="' + posCSS(w) + fontCSS(w) + '">' + inner(w, p, c) + '</div>').join(''); }
  function styleStage(el, p) { el.style.background = pageBg(p); el.style.color = p.ink; el.style.fontFamily = "'" + (p.font || 'Archivo') + "', system-ui, sans-serif"; }
  function each(root, fn) {
    const p = root._page; if (!p) return;
    root.querySelectorAll(':scope > .w').forEach(el => { const w = p.widgets.find(x => x.id === el.dataset.id); const d = w && widgets[w.type]; if (d) fn(el.firstElementChild || el, w, d); });
  }
  // draw a page into a stage element
  function draw(stage, p) {
    stage._page = p; styleStage(stage, p);
    stage.innerHTML = pageHTML(p);
    const c = ctx();
    each(stage, (el, w, d) => { if (d.mount) try { d.mount(el, w, c); } catch (e) { console.error(e); } });
  }
  // scale design px (as if 1920×1080) to this screen, then shrink any text that overflows its box
  function fit(frame, stage) {
    const k = Math.min(frame.clientWidth / 1920, frame.clientHeight / 1080) || 1;
    stage.style.setProperty('--k', k);
    stage.querySelectorAll('[data-fs]').forEach(el => {
      const base = +el.dataset.fs * k, box = el.closest('.w') || el.parentElement;
      const over = () => el.scrollHeight > box.clientHeight + 1 || el.scrollWidth > box.clientWidth + 1;
      let f = 1; el.style.fontSize = base + 'px';
      // data-grow="2": allow text to grow up to 2× to fill spare room (e.g. a tall screen)
      const g = +el.dataset.grow || 1;
      if (g > 1 && !over()) { while (f < g) { f = Math.min(g, f + 0.05); el.style.fontSize = base * f + 'px'; if (over()) { f -= 0.05; el.style.fontSize = base * f + 'px'; break; } } }
      while (f > 0.3 && over()) { f -= 0.04; el.style.fontSize = base * f + 'px'; }
    });
    return k;
  }
  // a widget's hold(el, w, ctx) -> true asks the screen to keep the page up past its time (e.g. the train board finishing a scroll)
  function holdPage(stage) { let r = false; const c = ctx(); each(stage, (el, w, d) => { if (d.hold) try { if (d.hold(el, w, c)) r = true; } catch (e) {} }); return r; }
  function tick(stage) { const c = ctx(); const pp = stage._page; if (pp && pp.bgWx && pp.bgWx.on) { const b = pageBg(pp); if (stage._bg !== b) { stage._bg = b; stage.style.background = b; } } each(stage, (el, w, d) => { if (d.tick) try { d.tick(el, w, c); } catch (e) {} }); }
  // re-render widgets that use a data id when it changes
  function refreshData(stage, id) {
    const c = ctx(); let any = false;
    each(stage, (el, w, d) => {
      if (!(typeof d.uses === 'function' ? d.uses(w) : d.uses || []).includes(id)) return;
      el.parentElement.innerHTML = inner(w, stage._page, c); any = true;
      const nel = stage.querySelector('[data-id="' + w.id + '"]'); if (d.mount && nel) try { d.mount(nel.firstElementChild || nel, w, c); } catch (e) {}
    });
    if (any) fit(stage.parentElement, stage);
  }

  window.VenueScroller = {
    API_VERSION, COLS, ROWS, esc, uid, clone, ls,
    addon, loadAddon, loadAddons, addons, widgets, templates, status,
    data: id => data[id], setData, subscribe: f => subs.add(f), startProviders, restartProviders,
    get config() { return S; }, set config(v) { S = v; },
    boot, normalise, sample, page, widget, store, chan,
    usedAssets, packBackup, unpackBackup, addBackup, downloadBackup,
    ctx, posCSS, draw, wxGradient, WG, fit, tick, refreshData, pageActive, weatherOk, WX_RULES, scheduleText, takeover, holdPage, overlays, TAKE_STYLES, loadFonts, BUILTIN_FONTS
  };
})();
