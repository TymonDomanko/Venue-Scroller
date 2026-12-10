/* Built-in add-on: Rain radar.
   Animated rain radar for the last ~2 hours from RainViewer, over an OpenStreetMap base map.
   RainViewer's free service is for personal and educational use, zooms to level 7 at most and
   allows about 100 requests a minute per screen; it must be credited on screen.
   A self-hosted RainViewer-compatible server (e.g. LibreWXR) can be used instead under the
   radar settings. */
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
      defaults: { w: 46, h: 23, zoom: '7', frames: 6, speed: 0.7, opacity: 0.8, lat: '', lon: '', showTime: true, legend: true },
      fields: [
        ['zoom', 'Zoom (7 is closest)', 'sel', ['5', '6', '7']],
        ['frames', 'Frames in the loop (1–13)', 'num'],
        ['speed', 'Seconds per frame', 'num'],
        ['opacity', 'Radar opacity (0–1)', 'num'],
        ['lat', 'Centre latitude (empty = venue)', 'text'],
        ['lon', 'Centre longitude (empty = venue)', 'text'],
        ['showTime', 'Show radar time', 'chk'],
        ['legend', 'Show rain legend', 'chk']
      ],
      render(w, ctx) {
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
