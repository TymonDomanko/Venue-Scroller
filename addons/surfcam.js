/* Add-on: "Surf cam" — a live beach webcam still that refreshes, plus an optional swell strip
   (wave height, period, direction, sea temperature from Open-Meteo Marine, CC BY 4.0, free non-commercial).
   Load in the screen maker under Add-ons:  addons/surfcam.js
   Live video mode plays an HLS (.m3u8) stream; the stream address is a setting. Defaults to North Bondi SLSC "Surf Watch South" (https://northbondisurfclub.com/webcam/). */
(function () {
  var VS = window.VenueScroller;
  var BASE = (document.currentScript && document.currentScript.src || '').replace(/addons\/[^\/]*$/, '');
  var hlsLoad;
  function loadHls() {   // hls.js is only needed for HLS video in browsers other than Safari; loaded once, on demand
    if (window.Hls) return Promise.resolve();
    return hlsLoad || (hlsLoad = new Promise(function (ok, no) { var s = document.createElement('script'); s.src = BASE + 'js/hls.light.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); }));
  }
  var live = {};   // stream address -> one <video> kept running in the background, so a page that comes round shows picture straight away
  function ensure(src, fit) {
    var v = live[src];
    if (!v) {
      v = live[src] = document.createElement('video');
      v.className = 'sc-img'; v.muted = true; v.defaultMuted = true; v.playsInline = true; v.autoplay = true;
      play(v, src);
    }
    v.style.objectFit = fit === 'contain' ? 'contain' : 'cover';
    return v;
  }
  function play(v, src) {
    if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = src; v.play().catch(function () {}); return; }
    loadHls().then(function () {
      if (!window.Hls || !Hls.isSupported()) return;
      // stay several segments behind the live edge (about 9 s) so short network stalls don't make the picture stutter
      var h = new Hls({ lowLatencyMode: false, liveSyncDurationCount: 6, liveMaxLatencyDurationCount: 14, maxBufferLength: 30, maxMaxBufferLength: 60, backBufferLength: 10, maxBufferHole: 0.5, nudgeMaxRetry: 10, enableWorker: true });
      v._hls = h; h.loadSource(src); h.attachMedia(v);
      h.on(Hls.Events.ERROR, function (e, d) { if (d.fatal) { if (d.type === Hls.ErrorTypes.NETWORK_ERROR) h.startLoad(); else h.recoverMediaError(); } });
      v.play().catch(function () {});
    });
  }
  var CAMS = {
    'North Bondi: Surf Watch South': 'https://s116.ipcamlive.com/streams/74jpxztxm5qs9uojl/stream.m3u8',
    'North Bondi: Surf Watch North': 'https://s126.ipcamlive.com/streams/7ec9awuenteoxidkm/stream.m3u8'
  };
  function streamOf(w) { return CAMS[w.camera] || String(w.stream || '').trim(); }
  var DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  function dir(d) { return d == null ? '' : DIRS[Math.round(((+d % 360) + 360) % 360 / 22.5) % 16]; }
  function n1(v) { return v == null || isNaN(v) ? '–' : (Math.round(v * 10) / 10).toString(); }
  function url(w) {
    var u = String(w.image || '').trim();
    if (!u) return '';
    return u + (u.indexOf('?') < 0 ? '?' : '&') + '_=' + Date.now();
  }
  function strip(w, ctx) {
    var d = ctx.data('surf');
    if (!w.strip) return '';
    if (!d) return '<div class="sc-strip"><span class="sc-dim">Loading swell…</span></div>';
    var cell = function (l, v) { return '<div class="sc-cell"><b>' + ctx.esc(v) + '</b><span>' + ctx.esc(l) + '</span></div>'; };
    return '<div class="sc-strip" data-fs="34">' +
      cell('Wave height', n1(d.wave) + ' m') +
      cell('Swell', n1(d.swell) + ' m ' + n1(d.swellPeriod) + ' s') +
      cell('Direction', dir(d.swellDir) + (d.swellDir != null ? ' ' + Math.round(d.swellDir) + '°' : '')) +
      (d.sst != null ? cell('Sea temp', n1(d.sst) + ' °C') : '') + '</div>';
  }
  VS.addon({
    id: 'surfcam',
    name: 'Surf cam',
    version: '1.0.0',
    widgets: {
      surfcam: {
        label: 'Surf cam',
        defaults: { w: 30, h: 17, mode: 'Live video (HLS)', camera: 'North Bondi: Surf Watch South', stream: '', image: '', every: 60, strip: true, lat: -33.8915, lon: 151.2767, caption: 'North Bondi, live', fit: 'cover', color: '' },
        fields: [
          ['mode', 'Camera source', 'sel', ['Live video (HLS)', 'Still image']],
          ['camera', 'Camera', 'sel', Object.keys(CAMS).concat(['Custom stream address']), function (w) { return w.mode !== 'Still image'; }],
          ['stream', 'Stream address (.m3u8)', 'text', null, function (w) { return w.mode !== 'Still image' && !CAMS[w.camera]; }],
          ['image', 'Camera image address', 'text', null, function (w) { return w.mode === 'Still image'; }],
          ['every', 'Refresh every (seconds)', 'num', null, function (w) { return w.mode === 'Still image'; }],
          ['fit', 'Picture fit', 'sel', ['cover', 'contain']],
          ['caption', 'Caption (blank for none)', 'text'],
          ['strip', 'Show swell strip', 'chk'],
          ['lat', 'Latitude (swell)', 'num', null, function (w) { return w.strip; }],
          ['lon', 'Longitude (swell)', 'num', null, function (w) { return w.strip; }],
          ['color', 'Text colour', 'color']
        ],
        uses: function (w) { return w.strip ? ['surf'] : []; },
        render: function (w, ctx, page) {
          var live = w.mode !== 'Still image';
          var src = live ? '' : url(w);
          var img = live
            ? (streamOf(w)
              ? '<div class="sc-vid"></div>'
              : '<div class="sc-none">Add the stream address in settings</div>')
            : src
            ? '<img class="sc-img" alt="" referrerpolicy="no-referrer" style="object-fit:' + ctx.esc(w.fit === 'contain' ? 'contain' : 'cover') + '" src="' + ctx.esc(src) + '">'
            : '<div class="sc-none">Add the camera image address in settings</div>';
          return '<div class="sc" style="color:' + ctx.esc(w.color || page.ink) + '">' + img +
            (w.caption ? '<div class="sc-cap" data-fs="30">' + ctx.esc(w.caption) + '</div>' : '') + strip(w, ctx) + '</div>';
        },
        mount: function (el, w) {
          var box = el.querySelector('.sc-vid');
          if (!box || !streamOf(w)) return;
          var v = ensure(streamOf(w), w.fit);
          box.appendChild(v);   // moves the running player in; it keeps playing across redraws
          if (v.paused) v.play().catch(function () {});
        },
        tick: function (el, w) {
          var v = el.querySelector('video.sc-img');
          if (v && v.paused) v.play().catch(function () {});
          var img = el.querySelector('img.sc-img');
          var every = Math.max(10, +w.every || 60) * 1000;
          if (!img || Date.now() - (+el.dataset.t || 0) < every) return;
          el.dataset.t = Date.now();
          var p = new Image(), next = url(w);
          p.onload = function () { img.src = next; };   // swap only once the new frame has loaded
          p.referrerPolicy = 'no-referrer';
          p.src = next;
        }
      }
    },
    templates: {
      surfcam: { name: 'Surf cam', make: function (W) { return [W('surfcam', 2, 2, 44, 23)]; } }
    },
    data: {
      id: 'surf', every: 1800, always: true,   // always: starts the live players at boot, before their page is shown
      sig: function (ctx) { return ''; },
      fetch: async function (ctx) {
        var lat = -33.8915, lon = 151.2767, strip = false;
        try {
          var pg = (VS.config && VS.config.pages) || [];
          for (var i = 0; i < pg.length; i++) for (var j = 0; j < (pg[i].widgets || []).length; j++) {
            var w = pg[i].widgets[j];
            if (w.type !== 'surfcam') continue;
            if (w.mode !== 'Still image' && streamOf(w)) ensure(streamOf(w), w.fit);
            if (w.strip) { strip = true; lat = +w.lat || lat; lon = +w.lon || lon; }
          }
        } catch (e) {}
        if (!strip) return null;
        var u = 'https://marine-api.open-meteo.com/v1/marine?latitude=' + lat + '&longitude=' + lon +
          '&current=wave_height,wave_direction,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature&timezone=auto';
        var r = await fetch(u);
        if (!r.ok) throw new Error('marine ' + r.status);
        var c = (await r.json()).current || {};
        return { wave: c.wave_height, swell: c.swell_wave_height, swellPeriod: c.swell_wave_period, swellDir: c.swell_wave_direction, sst: c.sea_surface_temperature };
      }
    },
    css: '.sc{position:relative;width:100%;height:100%;overflow:hidden;border-radius:calc(var(--k)*14px);background:#0b2233;font-weight:700}' +
      '.sc-img{background:#000;position:absolute;inset:0;width:100%;height:100%}' +
      '.sc-none{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:.7;font-size:calc(var(--k)*30px)}' +
      '.sc-cap{position:absolute;left:calc(var(--k)*20px);top:calc(var(--k)*14px);font-size:calc(var(--k)*30px);color:#fff;text-shadow:0 1px 6px #000a}' +
      '.sc-strip{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:space-around;gap:calc(var(--k)*16px);padding:calc(var(--k)*14px) calc(var(--k)*20px);background:linear-gradient(transparent,#000b);color:#fff}' +
      '.sc-cell{display:flex;flex-direction:column;align-items:center;line-height:1.1}.sc-cell b{font-size:calc(var(--k)*40px)}.sc-cell span,.sc-dim{font-size:calc(var(--k)*20px);opacity:.8;font-weight:600}'
  });
})();
