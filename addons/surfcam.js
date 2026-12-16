/* Add-on: "Surf cam" — a live beach webcam still that refreshes, plus an optional swell strip
   (wave height, period, direction, sea temperature from Open-Meteo Marine, CC BY 4.0, free non-commercial).
   Load in the screen maker under Add-ons:  addons/surfcam.js
   Live stream mode embeds the club's IPCamLive player (the club must allow the site's domain). Defaults to North Bondi SLSC "Surf Watch South" (https://northbondisurfclub.com/webcam/). */
(function () {
  var VS = window.VenueScroller;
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
        defaults: { w: 30, h: 17, mode: 'Live stream (IPCamLive)', alias: '687a39cf71c58', image: '', every: 60, strip: true, lat: -33.8915, lon: 151.2767, caption: 'North Bondi, live', fit: 'cover', color: '' },
        fields: [
          ['mode', 'Camera source', 'sel', ['Live stream (IPCamLive)', 'Still image']],
          ['alias', 'IPCamLive camera ID (South = 687a39cf71c58, North = 669243ec21d29)', 'text', null, function (w) { return w.mode !== 'Still image'; }],
          ['image', 'Camera image address', 'text', null, function (w) { return w.mode === 'Still image'; }],
          ['every', 'Refresh every (seconds)', 'num', null, function (w) { return w.mode === 'Still image'; }],
          ['fit', 'Picture fit', 'sel', ['cover', 'contain'], function (w) { return w.mode === 'Still image'; }],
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
            ? (String(w.alias || '').trim()
              ? '<iframe class="sc-img" allow="autoplay" referrerpolicy="origin" scrolling="no" style="border:0" src="https://g3.ipcamlive.com/player/player.php?alias=' + encodeURIComponent(String(w.alias).trim()) + '&autoplay=1&mute=1&disablevideocontrols=1&skin=white"></iframe>'
              : '<div class="sc-none">Add the IPCamLive camera ID in settings</div>')
            : src
            ? '<img class="sc-img" alt="" referrerpolicy="no-referrer" style="object-fit:' + ctx.esc(w.fit === 'contain' ? 'contain' : 'cover') + '" src="' + ctx.esc(src) + '">'
            : '<div class="sc-none">Add the camera image address in settings</div>';
          return '<div class="sc" style="color:' + ctx.esc(w.color || page.ink) + '">' + img +
            (w.caption ? '<div class="sc-cap" data-fs="30">' + ctx.esc(w.caption) + '</div>' : '') + strip(w, ctx) + '</div>';
        },
        tick: function (el, w) {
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
      id: 'surf', every: 1800,
      sig: function (ctx) { return ''; },
      fetch: async function (ctx) {
        var lat = -33.8915, lon = 151.2767;
        try {
          var cfg = VS.config; var pg = cfg && cfg.pages || [];
          for (var i = 0; i < pg.length; i++) for (var j = 0; j < (pg[i].widgets || []).length; j++) {
            var w = pg[i].widgets[j];
            if (w.type === 'surfcam' && w.strip) { lat = +w.lat || lat; lon = +w.lon || lon; }
          }
        } catch (e) {}
        var u = 'https://marine-api.open-meteo.com/v1/marine?latitude=' + lat + '&longitude=' + lon +
          '&current=wave_height,wave_direction,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature&timezone=auto';
        var r = await fetch(u);
        if (!r.ok) throw new Error('marine ' + r.status);
        var c = (await r.json()).current || {};
        return { wave: c.wave_height, swell: c.swell_wave_height, swellPeriod: c.swell_wave_period, swellDir: c.swell_wave_direction, sst: c.sea_surface_temperature };
      }
    },
    css: '.sc{position:relative;width:100%;height:100%;overflow:hidden;border-radius:calc(var(--k)*14px);background:#0b2233;font-weight:700}' +
      '.sc-img{position:absolute;inset:0;width:100%;height:100%}' +
      '.sc-none{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:.7;font-size:calc(var(--k)*30px)}' +
      '.sc-cap{position:absolute;left:calc(var(--k)*20px);top:calc(var(--k)*14px);font-size:calc(var(--k)*30px);color:#fff;text-shadow:0 1px 6px #000a}' +
      '.sc-strip{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:space-around;gap:calc(var(--k)*16px);padding:calc(var(--k)*14px) calc(var(--k)*20px);background:linear-gradient(transparent,#000b);color:#fff}' +
      '.sc-cell{display:flex;flex-direction:column;align-items:center;line-height:1.1}.sc-cell b{font-size:calc(var(--k)*40px)}.sc-cell span,.sc-dim{font-size:calc(var(--k)*20px);opacity:.8;font-weight:600}'
  });
})();
