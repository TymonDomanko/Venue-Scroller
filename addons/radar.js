/* Built-in add-on: Rain radar.
   Two sources:
   - RainViewer (default, free for personal/educational use, zoom ≤ 7).
   - BoM radar (sharper: 64–512 km loops from BoM's radar network), fetched by your own data worker
     from BoM's anonymous FTP. BoM's free radar is for personal or in-house use only, so the worker
     serves it only to setups that carry its BOM_RADAR_KEY.

   Animated rain radar for the last ~2 hours from RainViewer, over an OpenStreetMap base map.
   RainViewer's free service is for personal and educational use, zooms to level 7 at most and
   allows about 100 requests a minute per screen; it must be credited on screen.
   A self-hosted RainViewer-compatible server (e.g. LibreWXR) can be used instead under the
   radar settings. */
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
      label: 'Rain radar', uses: ['radar'],
      defaults: { w: 46, h: 23, source: 'RainViewer', bomRadar: 71, bomRange: '128 km', bomKey: '', bomZoom: 1, zoom: '7', frames: 6, speed: 0.7, opacity: 0.8, lat: '', lon: '', showTime: true, legend: true },
      fields: [
        ['source', 'Radar source', 'sel', ['RainViewer', 'BoM (own worker)']],
        ['bomRadar', 'BoM radar number (e.g. 71 = Sydney, Terrey Hills)', 'num'],
        ['bomRange', 'BoM radar range', 'sel', ['64 km', '128 km', '256 km', '512 km']],
        ['bomZoom', 'BoM zoom in (1 = whole radar, 2 = twice as close, up to 4)', 'num'],
        ['bomKey', 'BoM radar key (same as the worker’s BOM_RADAR_KEY)', 'text'],
        ['zoom', 'RainViewer zoom (7 is closest)', 'sel', ['5', '6', '7']],
        ['frames', 'Frames in the loop (1–13)', 'num'],
        ['speed', 'Seconds per frame', 'num'],
        ['opacity', 'Radar opacity (0–1)', 'num'],
        ['lat', 'Centre latitude (empty = venue)', 'text'],
        ['lon', 'Centre longitude (empty = venue)', 'text'],
        ['showTime', 'Show radar time', 'chk'],
        ['legend', 'Show rain legend', 'chk']
      ],
      render(w, ctx) {
        if (w.source === 'BoM (own worker)') return bomShell(w, ctx, 'Loading BoM radar…');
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
.rdr-l img { position: absolute; display: block; max-width: none; }
.rdr-f { transition: opacity .25s linear; image-rendering: auto; }
.rdr-pin { position: absolute; left: 50%; top: 50%; width: calc(var(--k) * 22px); height: calc(var(--k) * 22px); margin: calc(var(--k) * -11px) 0 0 calc(var(--k) * -11px); border-radius: 50%; background: #ff4f00; border: calc(var(--k) * 4px) solid #fff; box-shadow: 0 0 0 calc(var(--k) * 2px) rgba(0,0,0,.35); }
.rdr-time, .rdr-leg, .rdr-attr { position: absolute; background: rgba(0,0,0,.72); color: #fff; border-radius: calc(var(--k) * 8px); padding: .3em .6em; }
.rdr-time { left: calc(var(--k) * 16px); top: calc(var(--k) * 16px); font-size: calc(var(--k) * 34px); font-weight: 800; }
.rdr-leg { right: calc(var(--k) * 16px); top: calc(var(--k) * 16px); display: flex; align-items: center; gap: .5em; font-size: calc(var(--k) * 22px); }
.rdr-leg i { width: calc(var(--k) * 160px); height: calc(var(--k) * 14px); border-radius: 99px; background: linear-gradient(90deg, #88ddee, #0099cc, #005588, #ffee00, #ff8800, #ff2200); }
.rdr-attr { right: calc(var(--k) * 10px); bottom: calc(var(--k) * 10px); font-size: calc(var(--k) * 16px); opacity: .85; }
`
});
