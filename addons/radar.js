/* Built-in add-on: Rain radar. Animated rain radar for the last ~2 hours. Three sources:
   - RainViewer (default), over an OpenStreetMap base map. Free for personal and educational use,
     zooms to level 7 at most, allows about 100 requests a minute per screen, and must be credited
     on screen. A self-hosted RainViewer-compatible server (e.g. LibreWXR) can be used instead under
     the radar settings (addon settings `metaUrl` and `baseUrl`).
   - BoM (own worker): BoM's radar loops (64–512 km), fetched by your own data worker from BoM's
     anonymous FTP.
   - BoM map (experimental): the zoomable tiled radar behind BoM's own site, over OpenStreetMap.
     The worker only lists the frames; the browser loads the tiles from BoM.
   BoM's free radar is for personal or in-house use only, so the worker serves both BoM sources only
   to setups that carry its BOM_RADAR_KEY. */
// ---------------- BoM radar (through your own worker) ----------------
const BOM_LEGEND = ['#f5f5ff', '#b4b4ff', '#7878ff', '#1414ff', '#00d8c3', '#009690', '#006666', '#ffff00', '#ffc800', '#ff9600', '#ff6400', '#ff0000', '#c80000', '#780000', '#280000'];
const bomCache = {}; // id -> { at, frames }
function bomId(w) { const n = String(Math.max(1, Math.min(999, +w.bomRadar || 71))).padStart(2, '0'); return 'IDR' + n + ({ '64 km': 4, '128 km': 3, '256 km': 2, '512 km': 1 }[w.bomRange] || 3); }
function bomShell(w, ctx, msg) {
  return '<div class="rdr rdr-bom"><div class="rdr-sq" style="--z:' + Math.max(1, Math.min(4, +w.bomZoom || 1)) + '"></div>' + (msg ? '<div class="rdr-msg rdr-over">' + ctx.esc(msg) + '</div>' : '') +
    (w.showTime ? '<span class="rdr-time"></span>' : '') +
    (w.legend ? '<span class="rdr-leg"><b>Light</b><i style="background:linear-gradient(90deg,' + BOM_LEGEND.join(',') + ')"></i><b>Heavy</b></span>' : '') +
    '<span class="rdr-attr">Radar: Bureau of Meteorology · ' + ctx.esc(bomId(w)) + ' · ' + ctx.esc(w.bomRange || '128 km') + '</span></div>';
}
async function bomMount(el, w, ctx) {
  const base = (ctx.proxy || '').replace(/\/+$/, ''), id = bomId(w), k = encodeURIComponent(w.bomKey || '');
  const say = t => { let m = el.querySelector('.rdr-msg'); if (!m) { m = document.createElement('div'); m.className = 'rdr-msg rdr-over'; el.appendChild(m); } m.textContent = t; };
  if (!base) { say('BoM radar needs your data worker.'); return; }
  if (!w.bomKey) { say('Enter the BoM radar key in the radar settings.'); return; }
  const img = f => base + '/bom/radar/img/' + f + '?k=' + k;
  const draw = async () => {
    let c = bomCache[id];
    if (!c || Date.now() - c.at > 120000) {
      try {
        const r = await fetch(base + '/bom/radar/frames?id=' + id + '&k=' + k);
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
        c = bomCache[id] = { at: Date.now(), frames: j.frames || [] };
      } catch (e) { if (!c) { say(e.message || String(e)); return; } }
    }
    if (!c.frames.length) { say('No recent frames for ' + id + '. Check the radar number and range.'); return; }
    const frames = c.frames.slice(-Math.max(1, Math.min(10, +w.frames || 6)));
    const sq = el.querySelector('.rdr-sq'); if (!sq) return;
    const op = Math.max(0, Math.min(1, w.opacity === '' ? 0.8 : +w.opacity));
    // BoM layers: background and topography under the rain, range rings and town names over it
    sq.innerHTML = ['background', 'topography'].map(l => '<img alt="" src="' + ctx.esc(img(id + '.' + l + '.png')) + '" onerror="this.remove()">').join('') +
      frames.map((f, j) => '<img alt="" class="rdr-bf" data-k="' + j + '" style="opacity:0" src="' + ctx.esc(img(f)) + '">').join('') +
      ['range', 'locations'].map(l => '<img alt="" src="' + ctx.esc(img(id + '.' + l + '.png')) + '" onerror="this.remove()">').join('');
    const m = el.querySelector('.rdr-msg'); if (m) m.remove();
    const layers = sq.querySelectorAll('.rdr-bf'), label = el.querySelector('.rdr-time');
    const when = f => { const t = /T\.(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)/.exec(f); return t ? new Date(Date.UTC(+t[1], t[2] - 1, +t[3], +t[4], +t[5])) : null; };
    let kk = frames.length - 1, hold = 0;
    const show = () => { layers.forEach((l, j) => { l.style.opacity = j === kk ? op : 0; }); if (label) { const d = when(frames[kk]); label.textContent = 'Radar ' + (d ? ctx.fmtTime(d) : '') + (kk === frames.length - 1 ? ' (latest)' : ''); } };
    show();
    clearInterval(el._loop);
    if (frames.length > 1) el._loop = setInterval(() => {
      if (!el.isConnected) { clearInterval(el._loop); return; }
      if (kk === frames.length - 1 && hold++ < 2) return;
      hold = 0; kk = (kk + 1) % frames.length; show();
    }, Math.max(250, (+w.speed || 0.7) * 1000));
  };
  await draw();
  // new BoM frames arrive about every 6 minutes
  const t = setInterval(() => { if (!el.isConnected) { clearInterval(t); clearInterval(el._loop); return; } bomCache[id] && (bomCache[id].at = 0); draw(); }, 5 * 60 * 1000);
}

// ---------------- BoM map radar (experimental): the zoomable tiled radar behind BoM's own site and app ----------------
// Frame times come from the worker (/bom/radar/tileframes); the tiles are loaded straight from api.bom.gov.au
// by the browser as plain images. This is not a published BoM feed, so it may change or stop without notice.
// BoM's tile grid is Web Mercator cropped to Australia: [topLeftY, columns, rows] per zoom, x origin 11584952, sharpest zoom 8.
const BOMT = { x0: 11584952, g: { 3: [4112728.171395, 2, 2], 4: [1608039.628546, 3, 3], 5: [355695.357122, 6, 5], 6: [-270476.778591, 11, 9], 7: [-583562.846447, 22, 17], 8: [-740105.880375, 43, 33] }, max: 8 };
const BOMT_URL = 'https://api.bom.gov.au/apikey/v1/mapping/timeseries/wmts/1.0.0/atm_surf_air_precip_reflectivity_dbz/default/';
const MERC = 20037508.342789244;
const toMerc = (lat, lon) => [lon / 180 * MERC, Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI * MERC];
// tiles of zoom zt (origin x0, top y0, cols x rows) covering a W x H view centred on metres (cx, cy) at view zoom z
function bomCover(cx, cy, z, W, H, zt, x0, y0, cols, rows) {
  const res = 2 * MERC / (256 * 2 ** z), span = 256 * 2 * MERC / (256 * 2 ** zt), out = [];
  const c0 = Math.max(0, Math.floor((cx - W / 2 * res - x0) / span)), c1 = Math.min(cols - 1, Math.floor((cx + W / 2 * res - x0) / span));
  const r0 = Math.max(0, Math.floor((y0 - cy - H / 2 * res) / span)), r1 = Math.min(rows - 1, Math.floor((y0 - cy + H / 2 * res) / span));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push({ r, c, left: (x0 + c * span - cx) / res + W / 2, top: (cy - (y0 - r * span)) / res + H / 2, size: span / res });
  return out;
}
async function bomMapMount(el, w, ctx) {
  const base = (ctx.proxy || '').replace(/\/+$/, ''), k = encodeURIComponent(w.bomKey || '');
  const say = t => { let m = el.querySelector('.rdr-msg'); if (!m) { m = document.createElement('div'); m.className = 'rdr-msg rdr-over'; el.appendChild(m); } m.textContent = t; };
  if (!base) { say('BoM radar needs your data worker.'); return; }
  if (!w.bomKey) { say('Enter the BoM radar key in the radar settings.'); return; }
  const lat = w.lat !== '' ? +w.lat : +ctx.venue.lat, lon = w.lon !== '' ? +w.lon : +ctx.venue.lon;
  if (!isFinite(lat) || !isFinite(lon)) { say('Set the weather location in Venue & data to show radar.'); return; }
  const baseURL = ctx.addonSettings('radar').baseUrl || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const map = el.querySelector('.rdr-map'), pin = el.querySelector('.rdr-pin');
  el._busy = true; setTimeout(() => { el._busy = false; }, 20000);
  const home = toMerc(lat, lon);
  // view state lives only on screen: starts on the venue, the wheel zooms, dragging pans
  const v = el._bomView || (el._bomView = { z: Math.min(16, Math.max(3, +w.bomMapZoom || 9)), x: home[0], y: home[1] });
  let frames = [], gen = 0;
  // Tiles load through a small queue (base map first, then newest frame back to oldest), each retried a few times,
  // so a burst of requests doesn't get throttled. The new set is built hidden and swapped in only once it has loaded,
  // so the map never blanks while tiles arrive. The screen waits on el._busy before showing this page.
  const tileOk = (im, u) => new Promise(res => {
    let n = 0, done = false;
    const end = ok => { if (!done) { done = true; clearTimeout(to); res(ok); } };
    const to = setTimeout(() => end(false), 12000);
    im.onload = () => end(true);
    im.onerror = () => { if (done) return; if (++n > 3) return end(false); setTimeout(() => { if (!done) im.src = u; }, 500 * n); };
    im.src = u;
  });
  const loadSet = async set => {
    const base = [...set.querySelectorAll('.rdr-l:not(.rdr-f) img')], layers = [...set.querySelectorAll('.rdr-f')].reverse();
    const q = base.concat(...layers.map(l => [...l.querySelectorAll('img')]));
    layers.forEach(l => { l._n = l.querySelectorAll('img').length; l._fail = 0; });
    let at = 0;
    const worker = async () => { while (at < q.length) { const im = q[at++], u = im.dataset.src; if (!(await tileOk(im, u))) { const l = im.closest('.rdr-f'); if (l) l._fail++; } } };
    await Promise.all(Array.from({ length: 8 }, worker));
    // a frame with a tile missing is skipped (the last good frames stay), unless every frame is incomplete
    const fl = layers.reverse();
    fl.forEach(l => { if (l._fail) l.dataset.bad = 1; if (l._n && l._fail >= l._n) l.dataset.dead = 1; });
    if (fl.length && fl.every(l => l.dataset.bad)) fl.forEach(l => { if (!l.dataset.dead) delete l.dataset.bad; });
  };
  const paint = () => {
    const my = ++gen;
    const W = el.clientWidth || 800, H = el.clientHeight || 450, res = 2 * MERC / (256 * 2 ** v.z);
    const img = (u, p) => '<img alt="" draggable="false" data-src="' + ctx.esc(u) + '" style="left:' + p.left + 'px;top:' + p.top + 'px;width:' + (p.size + 0.5) + 'px;height:' + (p.size + 0.5) + 'px">';
    const n = 2 ** v.z, zt = Math.min(v.z, BOMT.max), g = BOMT.g[zt];
    const osm = bomCover(v.x, v.y, v.z, W, H, v.z, -MERC, MERC, n, n).map(p => img(baseURL.replace('{z}', v.z).replace('{x}', p.c).replace('{y}', p.r), p)).join('');
    const rain = g ? bomCover(v.x, v.y, v.z, W, H, zt, BOMT.x0, g[0], g[1], g[2]) : [];
    const set = document.createElement('div');
    set.className = 'rdr-set'; set.style.cssText = 'position:absolute;inset:0;visibility:hidden';
    set.innerHTML = '<div class="rdr-l' + (w.bomDim ? ' rdr-dim' : '') + '">' + osm + '</div>' +
      frames.map((f, j) => '<div class="rdr-l rdr-f" data-k="' + j + '" style="opacity:0">' + rain.map(p => img(BOMT_URL + f + '/GoogleMapsCompatible_BoM/' + zt + '/' + p.r + '/' + p.c + '.png', p)).join('') + '</div>').join('');
    map.appendChild(set);
    el._busy = true;
    loadSet(set).then(() => {
      if (my !== gen || !el.isConnected) { set.remove(); return; }
      map.querySelectorAll('.rdr-set').forEach(o => { if (o !== set) o.remove(); });
      set.style.visibility = ''; set.classList.add('rdr-cur');
      if (pin) { pin.style.left = ((home[0] - v.x) / res + W / 2) + 'px'; pin.style.top = ((v.y - home[1]) / res + H / 2) + 'px'; }
      kk = Math.min(kk, frames.length - 1); show(); el._busy = false;
    });
  };
  let kk = 0, hold = 0;
  const show = () => {
    const layers = [...map.querySelectorAll('.rdr-cur .rdr-f')], label = el.querySelector('.rdr-time');
    if (!layers.length) return;
    if (layers[kk] && layers[kk].dataset.bad) { for (let i = 0; i < layers.length; i++) { kk = (kk + layers.length - 1) % layers.length; if (!layers[kk].dataset.bad) break; } }
    const op = Math.max(0, Math.min(1, w.opacity === '' ? 0.8 : +w.opacity));
    layers.forEach((l, j) => { l.style.opacity = j === kk && !l.dataset.bad ? op : 0; });
    if (label) { const d = new Date(frames[kk]); label.textContent = 'Radar ' + (isNaN(d) ? '' : ctx.fmtTime(d)); }
  };
  const load = async () => {
    try {
      const r = await fetch(base + '/bom/radar/tileframes?k=' + k);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      const f = (j.frames || []).slice(-Math.max(1, Math.min(9, +w.frames || 6)));
      if (f.join() !== frames.join()) { frames = f; kk = frames.length - 1; paint(); }
      if (!frames.length) { say('No recent BoM radar frames.'); el._busy = false; } else { const m = el.querySelector('.rdr-msg'); if (m) m.remove(); }
    } catch (e) { if (!frames.length) { say(e.message || String(e)); el._busy = false; } }
  };
  // controls: wheel zoom, drag to pan (no buttons)
  // repaint at most once per animation frame, so dragging doesn't rebuild every tile on each pointer event
  let raf = 0;
  const repaint = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (el.isConnected) paint(); }); };
  const zoom = d => { const z = Math.min(16, Math.max(3, v.z + d)); if (z !== v.z) { v.z = z; repaint(); } };
  let wheelAt = 0;
  el.onwheel = e => { e.preventDefault(); if (Date.now() - wheelAt > 250) { wheelAt = Date.now(); zoom(e.deltaY < 0 ? 1 : -1); } };
  let drag = null;
  el.onpointerdown = e => { if (e.button) return; drag = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y }; el.setPointerCapture(e.pointerId); };
  el.onpointermove = e => { if (!drag) return; const res = 2 * MERC / (256 * 2 ** v.z); v.x = drag.vx - (e.clientX - drag.x) * res; v.y = drag.vy + (e.clientY - drag.y) * res; repaint(); };
  el.onpointerup = el.onpointercancel = () => { drag = null; };
  await load();
  clearInterval(el._loop);
  el._loop = setInterval(() => {
    if (!el.isConnected) { clearInterval(el._loop); clearInterval(el._poll); return; }
    if (frames.length < 2) return;
    if (kk === frames.length - 1 && hold++ < 2) return;
    hold = 0; kk = (kk + 1) % frames.length; show();
  }, Math.max(250, (+w.speed || 0.7) * 1000));
  // BoM adds a frame about every 5 minutes: check only that often
  clearInterval(el._poll);
  el._poll = setInterval(() => { if (!el.isConnected) { clearInterval(el._poll); return; } load(); }, 5 * 60 * 1000);
}

const isFtp = w => w.source === 'BoM (own worker)', isMap = w => w.source === 'BoM map (experimental)', isBom = w => isFtp(w) || isMap(w), isRv = w => !isBom(w);

VenueScroller.addon({
  id: 'radar',
  name: 'Rain radar',
  version: '1.0.0',

  data: {
    id: 'radar', every: 600,
    async fetch(ctx) {
      const st = ctx.addonSettings('radar');
      const r = await fetch(st.metaUrl || 'https://api.rainviewer.com/public/weather-maps.json');
      if (!r.ok) throw new Error('radar HTTP ' + r.status);
      const j = await r.json();
      return { host: j.host, frames: ((j.radar && j.radar.past) || []).map(f => ({ time: f.time, path: f.path })) };
    }
  },

  widgets: {
    radar: {
      label: 'Rain radar',
      // only the RainViewer source reads the shared 'radar' data, so BoM widgets aren't redrawn (and their frames and map position lost) when it refreshes
      uses: w => isBom(w) ? [] : ['radar'],
      defaults: { w: 46, h: 23, source: 'RainViewer', bomRadar: 71, bomRange: '128 km', bomKey: '', bomZoom: 1, bomMapZoom: '9', bomDim: false, zoom: '7', frames: 6, speed: 0.7, opacity: 0.8, lat: '', lon: '', showTime: true, legend: true },
      fields: [
        // the fifth item of a field says when to show it, so only the chosen source's options appear
        ['source', 'Radar source', 'sel', ['RainViewer', 'BoM (own worker)', 'BoM map (experimental)']],
        ['bomRadar', 'BoM radar number (e.g. 71 = Sydney, Terrey Hills)', 'num', null, isFtp],
        ['bomRange', 'BoM radar range', 'sel', ['64 km', '128 km', '256 km', '512 km'], isFtp],
        ['bomZoom', 'BoM zoom in (1 = whole radar, 2 = twice as close, up to 4)', 'num', null, isFtp],
        ['bomMapZoom', 'Map zoom (3 = most of Australia, 9 = suburb, 16 = street)', 'sel', ['3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16'], isMap],
        ['bomDim', 'Dim the base map so light rain shows', 'chk', null, isMap],
        ['bomKey', 'BoM radar key (same as the worker’s BOM_RADAR_KEY)', 'text', null, isBom],
        ['zoom', 'RainViewer zoom (7 is closest)', 'sel', ['5', '6', '7'], isRv],
        ['frames', 'Frames in the loop (RainViewer up to 13, BoM up to 9–10)', 'num'],
        ['speed', 'Seconds per frame', 'num'],
        ['opacity', 'Radar opacity (0–1)', 'num'],
        ['lat', 'Centre latitude (empty = venue)', 'text', null, w => !isFtp(w)],
        ['lon', 'Centre longitude (empty = venue)', 'text', null, w => !isFtp(w)],
        ['showTime', 'Show radar time', 'chk'],
        ['legend', 'Show rain legend', 'chk']
      ],
      render(w, ctx) {
        if (w.source === 'BoM (own worker)') return bomShell(w, ctx, 'Loading BoM radar…');
        if (w.source === 'BoM map (experimental)') return '<div class="rdr rdr-mapmode"><div class="rdr-map"></div><i class="rdr-pin"><b>' + ctx.esc(ctx.venue.name || '') + '</b></i><div class="rdr-msg rdr-over">Loading BoM radar…</div>' +
          (w.showTime ? '<span class="rdr-time"></span>' : '') +
          (w.legend ? '<span class="rdr-leg rdr-leg-bl"><b>Light</b><i style="background:linear-gradient(90deg,' + BOM_LEGEND.join(',') + ')"></i><b>Heavy</b></span>' : '') +
          '<span class="rdr-attr">Radar: Bureau of Meteorology · Map © OpenStreetMap contributors</span></div>';
        const m = ctx.data('radar');
        const lat = w.lat !== '' ? +w.lat : +ctx.venue.lat, lon = w.lon !== '' ? +w.lon : +ctx.venue.lon;
        if (!isFinite(lat) || !isFinite(lon) || (ctx.venue.lat == null && w.lat === '')) return '<div class="rdr rdr-msg">Set the weather location in Venue &amp; data to show radar.</div>';
        if (!m) return '<div class="rdr rdr-msg">Loading radar…</div>';
        if (!m.frames.length) return '<div class="rdr rdr-msg">Radar unavailable right now.</div>';
        return '<div class="rdr" data-lat="' + lat + '" data-lon="' + lon + '"><div class="rdr-map"></div>' +
          '<i class="rdr-pin"></i>' +
          (w.showTime ? '<span class="rdr-time"></span>' : '') +
          (w.legend ? '<span class="rdr-leg"><b>Light</b><i></i><b>Heavy</b></span>' : '') +
          '<span class="rdr-attr">Radar: RainViewer · Map © OpenStreetMap contributors</span></div>';
      },
      mount(el, w, ctx) {
        if (w.source === 'BoM (own worker)') { bomMount(el, w, ctx); return; }
        if (w.source === 'BoM map (experimental)') { bomMapMount(el, w, ctx); return; }
        const m = ctx.data('radar'); if (!m || !el.dataset.lat) return;
        const st = ctx.addonSettings('radar');
        const baseURL = st.baseUrl || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
        const z = Math.min(7, Math.max(3, +w.zoom || 7)), n = 2 ** z;
        const W = el.clientWidth || 800, H = el.clientHeight || 450;
        // fewer, larger tiles keep each screen well under RainViewer's rate limit
        const T = Math.max(256, Math.ceil(W / 3.2));
        const lat = +el.dataset.lat * Math.PI / 180, lon = +el.dataset.lon;
        const cx = (lon + 180) / 360 * n, cy = (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n;
        const ox = cx * T - W / 2, oy = cy * T - H / 2;
        const x0 = Math.floor(ox / T), x1 = Math.floor((ox + W) / T), y0 = Math.max(0, Math.floor(oy / T)), y1 = Math.min(n - 1, Math.floor((oy + H) / T));
        const tiles = f => { let h = ''; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const xx = ((x % n) + n) % n; h += '<img alt="" loading="eager" src="' + ctx.esc(f(z, xx, y)) + '" style="left:' + (x * T - ox) + 'px;top:' + (y * T - oy) + 'px;width:' + T + 'px;height:' + T + 'px">'; } return h; };
        const frames = m.frames.slice(-Math.max(1, Math.min(13, +w.frames || 6)));
        const map = el.querySelector('.rdr-map');
        map.innerHTML = '<div class="rdr-l">' + tiles((z, x, y) => baseURL.replace('{z}', z).replace('{x}', x).replace('{y}', y)) + '</div>' +
          frames.map((f, k) => '<div class="rdr-l rdr-f" data-k="' + k + '" style="opacity:0">' + tiles((z, x, y) => m.host + f.path + '/256/' + z + '/' + x + '/' + y + '/2/1_1.png') + '</div>').join('');
        // a tile that fails is tried again a couple of times
        map.querySelectorAll('img').forEach(im => { let n = 0; const u = im.src; im.addEventListener('error', () => { if (++n <= 2) setTimeout(() => { im.src = u; }, 700 * n); }); });
        const layers = map.querySelectorAll('.rdr-f'), label = el.querySelector('.rdr-time');
        const op = Math.max(0, Math.min(1, w.opacity === '' ? 0.8 : +w.opacity));
        let k = frames.length - 1;
        const show = () => {
          layers.forEach((l, j) => { l.style.opacity = j === k ? op : 0; });
          if (label) label.textContent = 'Radar ' + ctx.fmtTime(new Date(frames[k].time * 1000)) + (k === frames.length - 1 ? ' (latest)' : '');
        };
        show();
        if (frames.length < 2) return;
        // loop through the frames, pausing on the latest one
        let hold = 0;
        const timer = setInterval(() => {
          if (!el.isConnected) { clearInterval(timer); return; }
          if (k === frames.length - 1 && hold++ < 2) return;
          hold = 0; k = (k + 1) % frames.length; show();
        }, Math.max(250, (+w.speed || 0.7) * 1000));
      }
    }
  },

  templates: {
    radar: { name: 'Rain radar', make: W => [W('text', 1, 1, 30, 2, { text: 'Rain radar', size: 56, weight: '800' }), W('radar', 1, 3, 46, 23)] }
  },

  css: `
.rdr { position: relative; overflow: hidden; border-radius: calc(var(--k) * 16px); background: #dfe6ea; }
.w-radar { container-type: size; }
.rdr-bom { background: #0b1626; }
.rdr-sq { position: absolute; top: 0; bottom: 0; left: 50%; width: min(100cqw, 100cqh); transform: translateX(-50%) scale(var(--z, 1)); }
.rdr-sq img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.rdr-bf { transition: opacity .25s linear; }
.rdr-over { position: absolute; inset: 0; background: rgba(11,22,38,.55); color: #fff; }
.rdr-msg { display: grid; place-items: center; text-align: center; font-size: calc(var(--k) * 32px); color: #333; padding: 1em; }
.rdr-map, .rdr-l { position: absolute; inset: 0; }
.rdr-map { z-index: 0; overflow: hidden; }
.rdr-mapmode .rdr-pin, .rdr-mapmode .rdr-time, .rdr-mapmode .rdr-leg, .rdr-mapmode .rdr-attr, .rdr-mapmode .rdr-msg { z-index: 2; }
.rdr-l img { position: absolute; display: block; max-width: none; }
.rdr-f { transition: opacity .25s linear; image-rendering: auto; }
.rdr-pin { position: absolute; left: 50%; top: 50%; width: calc(var(--k) * 22px); height: calc(var(--k) * 22px); margin: calc(var(--k) * -11px) 0 0 calc(var(--k) * -11px); border-radius: 50%; background: #ff4f00; border: calc(var(--k) * 4px) solid #fff; box-shadow: 0 0 0 calc(var(--k) * 2px) rgba(0,0,0,.35); }
.rdr-time, .rdr-leg, .rdr-attr { position: absolute; background: rgba(0,0,0,.72); color: #fff; border-radius: calc(var(--k) * 8px); padding: .3em .6em; }
.rdr-dim { filter: brightness(.45) saturate(.7); }
.rdr-mapmode { touch-action: none; cursor: grab; user-select: none; }
.rdr-pin b { position: absolute; left: calc(var(--k) * 30px); top: 50%; transform: translateY(-50%); white-space: nowrap; background: rgba(0,0,0,.72); color: #fff; font-style: normal; font-size: calc(var(--k) * 20px); font-weight: 800; line-height: 1.2; padding: .15em .5em; border-radius: calc(var(--k) * 8px); }
.rdr-time { left: calc(var(--k) * 16px); top: calc(var(--k) * 16px); font-size: calc(var(--k) * 34px); font-weight: 800; }
.rdr-leg { right: calc(var(--k) * 16px); top: calc(var(--k) * 16px); display: flex; align-items: center; gap: .5em; font-size: calc(var(--k) * 22px); }
.rdr-leg-bl { right: auto; top: auto; left: calc(var(--k) * 16px); bottom: calc(var(--k) * 16px); }
.rdr-leg i { width: calc(var(--k) * 160px); height: calc(var(--k) * 14px); border-radius: 99px; background: linear-gradient(90deg, #88ddee, #0099cc, #005588, #ffee00, #ff8800, #ff2200); }
.rdr-attr { right: calc(var(--k) * 10px); bottom: calc(var(--k) * 10px); font-size: calc(var(--k) * 16px); opacity: .85; }
`
});
