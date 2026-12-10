/* Widget definitions and rendering.
   Layout is a 48×27 grid stored as fractions of the screen, so pages fill any display.
   Sizes are in "design px" (as if the screen were 1920×1080) and scale with --k,
   the screen's size relative to 1920×1080. Text then shrinks further if it would overflow its box. */
(function () {
  'use strict';
  const G = 40; // design px per grid cell at 1920×1080
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ALIGN = ['left', 'center', 'right'], VAL = ['start', 'center', 'end'];

  // field: [key, label, kind, options]
  const TYPES = {
    text: { label: 'Text', def: { w: 24, h: 4, text: 'New text', size: 72, weight: '700', align: 'left', valign: 'center', color: '' },
      f: [['text', 'Text', 'area'], ['size', 'Size (px)', 'num'], ['weight', 'Weight', 'sel', ['400', '600', '800']], ['align', 'Align', 'sel', ALIGN], ['valign', 'Vertical', 'sel', VAL], ['color', 'Colour', 'color']] },
    clock: { label: 'Clock', def: { w: 16, h: 5, size: 160, secs: false, h24: false, align: 'left', color: '' },
      f: [['size', 'Size (px)', 'num'], ['secs', 'Show seconds', 'chk'], ['h24', '24-hour', 'chk'], ['align', 'Align', 'sel', ALIGN], ['color', 'Colour', 'color']] },
    date: { label: 'Date', def: { w: 22, h: 2, size: 48, fmt: 'long', align: 'left', color: '' },
      f: [['size', 'Size (px)', 'num'], ['fmt', 'Format', 'sel', ['long', 'short', 'weekday']], ['align', 'Align', 'sel', ALIGN], ['color', 'Colour', 'color']] },
    venue: { label: 'Venue info', def: { w: 22, h: 5, size: 36, sName: true, sAddr: true, sCity: true, sPhone: false, sWeb: false, align: 'left', color: '' },
      f: [['size', 'Size (px)', 'num'], ['sName', 'Name', 'chk'], ['sAddr', 'Address', 'chk'], ['sCity', 'Suburb', 'chk'], ['sPhone', 'Phone', 'chk'], ['sWeb', 'Website', 'chk'], ['align', 'Align', 'sel', ALIGN], ['color', 'Colour', 'color']] },
    weather: { label: 'Weather & safety', def: { w: 46, h: 22, size: 34, tTemp: true, tHum: true, tWind: true, tUV: true, tAQ: true, actions: true, tips: true,
        heatTips: 'Drink plenty of water\nStay Zooper Doopered\nRest in the shade\nWear light, loose clothes',
        uvTips: 'Avoid direct sun\nWear a hat\nApply sunscreen\nPop on sunnies', color: '' },
      f: [['size', 'Text size (px)', 'num'], ['tTemp', 'Temperature', 'chk'], ['tHum', 'Humidity', 'chk'], ['tWind', 'Wind', 'chk'], ['tUV', 'UV', 'chk'], ['tAQ', 'Air quality', 'chk'], ['actions', 'Safety actions', 'chk'], ['tips', 'Heat & sun tips', 'chk'], ['heatTips', 'Hot-weather tips (one per line, shown from 26° feels-like)', 'area'], ['uvTips', 'Sun tips (one per line, shown at UV 3+)', 'area'], ['color', 'Colour', 'color']] },
    wifi: { label: 'Wi-Fi card', def: { w: 22, h: 10, size: 44, color: '' }, f: [['size', 'Size (px)', 'num'], ['color', 'Colour', 'color']] },
    qr: { label: 'QR code', def: { w: 8, h: 9, value: 'https://{website}', label: 'Scan me', color: '' },
      f: [['value', 'Link or text', 'text'], ['label', 'Caption', 'text'], ['color', 'Colour', 'color']] },
    image: { label: 'Image', def: { w: 16, h: 10, src: '', fit: 'cover', radius: 0 }, f: [['src', 'Image', 'img'], ['fit', 'Fit', 'sel', ['cover', 'contain']], ['radius', 'Corner (px)', 'num']] },
    countdown: { label: 'Countdown', def: { w: 24, h: 5, mode: 'daily', time: '23:00', when: '', size: 140, done: 'Now!', align: 'left', color: '' },
      f: [['mode', 'Count to', 'sel', ['daily', 'date']], ['time', 'Time each day', 'time'], ['when', 'Date & time', 'datetime'], ['done', 'Text when reached', 'text'], ['size', 'Size (px)', 'num'], ['align', 'Align', 'sel', ALIGN], ['color', 'Colour', 'color']] },
    list: { label: 'Schedule list', def: { w: 30, h: 14, items: '7:00 pm | Doors open\n8:00 pm | Main act', size: 48, color: '' },
      f: [['items', 'Rows (time | item, one per line)', 'area'], ['size', 'Size (px)', 'num'], ['color', 'Colour', 'color']] },
    ticker: { label: 'Ticker', def: { w: 48, h: 2, x: 0, y: 25, text: 'Welcome to {name}', size: 40, speed: 25, bg: '#000000', color: '#ffffff' },
      f: [['text', 'Text', 'text'], ['size', 'Size (px)', 'num'], ['speed', 'Seconds per loop', 'num'], ['bg', 'Background', 'color'], ['color', 'Text colour', 'color']] },
    box: { label: 'Panel', def: { w: 20, h: 10, bg: '#ffffff', op: 0.12, radius: 24 }, f: [['bg', 'Colour', 'color'], ['op', 'Opacity (0–1)', 'num'], ['radius', 'Corner (px)', 'num']] }
  };

  let venue = {};
  const tz = () => { try { if (venue.tz) { Intl.DateTimeFormat([], { timeZone: venue.tz }); return venue.tz; } } catch (e) {} return undefined; };
  const fmtTime = (d, secs, h24) => d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', second: secs ? '2-digit' : undefined, hour12: !h24, timeZone: tz() }).replace(/\s?([ap])\.?m\.?/i, (m, a) => ' ' + a.toLowerCase() + 'm');
  const fmtDate = (d, f) => d.toLocaleDateString('en-AU', f === 'short' ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz() } : f === 'weekday' ? { weekday: 'long', timeZone: tz() } : { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz() });

  function fill(s) {
    const now = new Date(), L = window.LiveData ? LiveData.get() : {};
    const map = { name: venue.name, address: venue.address, city: venue.city, phone: venue.phone, website: venue.website,
      wifi: venue.wifiName, password: venue.wifiPass, date: fmtDate(now, 'long'), time: fmtTime(now), temp: L.wx && L.wx.temp != null ? Math.round(L.wx.temp) + '°' : '–' };
    return String(s || '').replace(/\{(\w+)\}/g, (m, k) => k in map ? (map[k] || '') : m);
  }

  function cdText(w) {
    let t;
    if (w.mode === 'date') t = w.when ? new Date(w.when) : null;
    else { const [h, m] = String(w.time || '').split(':').map(Number); t = new Date(); t.setHours(h || 0, m || 0, 0, 0); }
    if (!t || isNaN(t)) return '–';
    let s = Math.round((t - Date.now()) / 1000);
    if (s <= 0) return fill(w.done);
    const d = Math.floor(s / 86400); s %= 86400;
    const p = n => String(n).padStart(2, '0');
    return (d ? d + 'd ' : '') + p(Math.floor(s / 3600)) + ':' + p(Math.floor(s % 3600 / 60)) + ':' + p(s % 60);
  }

  const wifiStr = () => { const e = s => String(s || '').replace(/([\\;,:"])/g, '\\$1'); return 'WIFI:T:WPA;S:' + e(venue.wifiName) + ';P:' + e(venue.wifiPass) + ';;'; };
  const LV = ['#2e9e5b', '#f2c230', '#ff8a1f', '#e5322d'];

  function weatherHTML(w) {
    const L = LiveData.get(), x = L.wx, d = L.day || {}, s = LiveData.safety(L);
    if (!x) {
      const why = L.errors && (L.errors.bom || '');
      return '<div class="wx-empty"><b>Weather unavailable</b><span>' + esc(why || 'Loading BoM data…') + '</span></div>';
    }
    const tiles = [];
    const tile = (k, big, small, lv) => tiles.push('<div class="wx-t"' + (lv != null ? ' style="--lv:' + LV[lv] + '"' : '') + '><span class="k">' + k + '</span><b>' + big + '</b><span>' + small + '</span></div>');
    if (w.tTemp) tile('Temperature', x.temp != null ? Math.round(x.temp) + '°' : '–', 'Feels ' + (x.temp_feels_like != null ? Math.round(x.temp_feels_like) + '°' : '–') + (d.temp_max != null ? ' · max ' + d.temp_max + '°' : ''));
    if (w.tHum) tile('Humidity', x.humidity != null ? x.humidity + '%' : '–', x.rain_since_9am ? x.rain_since_9am + ' mm since 9am' : 'Relative');
    if (w.tWind) { const g = x.gust && x.gust.speed_kilometre; tile('Wind', (x.wind && x.wind.speed_kilometre != null ? x.wind.speed_kilometre : '–') + '<small> km/h</small>', ((x.wind && x.wind.direction) || '') + (g ? ' · gusts ' + g : ''), g >= 75 ? 3 : g >= 45 ? 2 : g >= 30 ? 1 : null); }
    if (w.tUV) {
      const u = L.uv && L.uv.index != null ? L.uv.index : null;
      const lv = u == null ? null : u >= 11 ? 3 : u >= 8 ? 2 : u >= 3 ? 1 : 0;
      tile('UV', u != null ? u.toFixed(0) : (d.uv && d.uv.max_index != null ? d.uv.max_index : '–'), u != null ? LiveData.uvCat(u) + (d.uv && d.uv.max_index ? ' · max ' + d.uv.max_index : '') : 'Max today', lv);
    }
    if (w.tAQ) {
      const a = L.aq;
      if (a && a.cat) tile('Air quality', esc(a.cat), 'Main: ' + esc(a.by || '–'), [0, 0, 1, 2, 3, 3][a.rank] != null ? [0, 0, 1, 2, 3, 3][a.rank] : null);
      else tile('Air quality', '–', a && a.none ? 'No NSW monitor nearby' : 'Loading');
    }
    // quick tips: hot-weather from 26° feels-like, sun from UV 3 (live, or forecast while the sun-protection window is on)
    const feels = x.temp_feels_like != null ? x.temp_feels_like : x.temp;
    const uvNow = L.uv && L.uv.index != null ? L.uv.index : null;
    const inWin = d.uv && d.uv.start_time && Date.now() >= Date.parse(d.uv.start_time) && Date.now() <= Date.parse(d.uv.end_time);
    const uvHigh = uvNow != null ? uvNow >= 3 : !!(inWin && d.uv.max_index >= 3);
    const lines = t => String(t || '').split('\n').map(v => v.trim()).filter(Boolean);
    const tipList = [].concat(feels != null && feels >= 26 ? lines(w.heatTips).map(t => ['heat', t]) : [], uvHigh ? lines(w.uvTips).map(t => ['sun', t]) : []);
    const tips = w.tips && tipList.length ? '<ul class="wx-tips">' + tipList.map(([k, t]) => '<li class="' + k + '">' + esc(t) + '</li>').join('') + '</ul>' : '';
    const acts = w.actions ? '<ol class="wx-a">' + s.items.slice(0, tips ? 4 : 5).map(i => '<li style="--lv:' + LV[i.lv] + '"><i>' + i.icon + '</i>' + esc(i.text) + '</li>').join('') + '</ol>' : '';
    const upd = L.at ? new Date(L.at) : null;
    const src = 'BoM' + (x.station ? ' · ' + esc(x.station.name) : '') + (L.uv && L.uv.site ? ' · UV: ARPANSA ' + esc(L.uv.site) : '') + (L.aq && L.aq.site ? ' · Air: NSW ' + esc(L.aq.site) : '') + (upd ? ' · updated ' + fmtTime(upd) : '');
    return '<div class="wx"><div class="wx-h"><div><span class="k">' + esc(fill('{city}') || 'Now') + '</span><h2>' + esc(d.short_text || 'Current conditions') + '</h2></div>' +
      '<div class="wx-s" style="--lv:' + LV[s.level] + '">' + s.label + '</div></div>' +
      '<div class="wx-ts n' + tiles.length + '">' + tiles.join('') + '</div>' + tips + acts + '<div class="wx-f">' + src + '</div></div>';
  }

  function inner(w, p) {
    const c = esc(w.color || p.ink), al = 'text-align:' + (w.align || 'left') + ';';
    switch (w.type) {
      case 'text': return '<div class="wt" data-live="tpl" data-tpl="' + esc(w.text) + '" data-fs="' + (+w.size || 48) + '" style="font-size:calc(var(--k) * ' + (+w.size || 48) + 'px);font-weight:' + esc(w.weight) + ';' + al + 'color:' + c + ';justify-content:' + ({ start: 'flex-start', end: 'flex-end' }[w.valign] || 'center') + '">' + esc(fill(w.text)) + '</div>';
      case 'clock': return '<div class="wt" data-live="clock" data-s="' + (w.secs ? 1 : 0) + '" data-h="' + (w.h24 ? 1 : 0) + '" data-fs="' + (+w.size) + '" style="font-size:calc(var(--k) * ' + (+w.size) + 'px);font-weight:800;' + al + 'color:' + c + ';font-variant-numeric:tabular-nums">' + esc(fmtTime(new Date(), w.secs, w.h24)) + '</div>';
      case 'date': return '<div class="wt" data-live="date" data-f="' + esc(w.fmt) + '" data-fs="' + (+w.size) + '" style="font-size:calc(var(--k) * ' + (+w.size) + 'px);' + al + 'color:' + c + '">' + esc(fmtDate(new Date(), w.fmt)) + '</div>';
      case 'venue': {
        const rows = [w.sName && ['b', venue.name], w.sAddr && ['', venue.address], w.sCity && ['', venue.city], w.sPhone && ['', venue.phone], w.sWeb && ['', venue.website]].filter(r => r && r[1]);
        return '<div class="wt col" data-fs="' + (+w.size) + '" style="font-size:calc(var(--k) * ' + (+w.size) + 'px);' + al + 'color:' + c + '">' + rows.map(r => '<div class="' + r[0] + '">' + esc(r[1]) + '</div>').join('') + '</div>';
      }
      case 'weather': return '<div class="wxw" data-live="wx" data-fs="' + (+w.size || 30) + '" style="font-size:calc(var(--k) * ' + (+w.size || 30) + 'px);color:' + c + ';--acc:' + esc(p.accent) + '">' + weatherHTML(w) + '</div>';
      case 'wifi': return '<div class="wifi" data-fs="' + (+w.size) + '" style="font-size:calc(var(--k) * ' + (+w.size) + 'px);color:' + c + '"><div class="qr" data-qr="' + esc(wifiStr()) + '"></div><div><span class="k">Free Wi-Fi</span><div class="b">' + esc(venue.wifiName) + '</div><span class="k">Password</span><div class="b">' + esc(venue.wifiPass) + '</div></div></div>';
      case 'qr': return '<div class="qrw" style="color:' + c + '"><div class="qr" data-qr="' + esc(fill(w.value)) + '"></div><div>' + esc(fill(w.label)) + '</div></div>';
      case 'image': return /^data:image\//.test(w.src || '') ? '<img src="' + esc(w.src) + '" alt="" style="object-fit:' + esc(w.fit) + ';border-radius:calc(var(--k) * ' + (+w.radius || 0) + 'px)">' : '<div class="ph">Add an image</div>';
      case 'countdown': return '<div class="wt" data-live="cd" data-w="' + esc(JSON.stringify({ mode: w.mode, time: w.time, when: w.when, done: w.done })) + '" data-fs="' + (+w.size) + '" style="font-size:calc(var(--k) * ' + (+w.size) + 'px);font-weight:800;' + al + 'color:' + c + ';font-variant-numeric:tabular-nums">' + esc(cdText(w)) + '</div>';
      case 'list': return '<div class="lst" data-fs="' + (+w.size) + '" style="font-size:calc(var(--k) * ' + (+w.size) + 'px);color:' + c + '">' + String(w.items || '').split('\n').filter(Boolean).map(l => { const [a, b] = l.split('|'); return b == null ? '<div><span></span><b>' + esc(fill(a)) + '</b></div>' : '<div><span style="color:' + esc(p.accent) + '">' + esc(a.trim()) + '</span><b>' + esc(fill(b.trim())) + '</b></div>'; }).join('') + '</div>';
      case 'ticker': { const t = esc(fill(w.text)); return '<div class="tick" style="background:' + esc(w.bg) + ';color:' + esc(w.color) + ';font-size:calc(var(--k) * ' + (+w.size) + 'px)"><div style="animation-duration:' + Math.max(3, +w.speed || 20) + 's"><span>' + t + '</span><span>' + t + '</span></div></div>'; }
      case 'box': return '<div class="box" style="background:' + esc(w.bg) + ';opacity:' + (+w.op) + ';border-radius:calc(var(--k) * ' + (+w.radius || 0) + 'px)"></div>';
    }
    return '';
  }

  const pct = (v, n) => +(v / n * 100).toFixed(4) + '%';
  const posCSS = w => 'left:' + pct(w.x, 48) + ';top:' + pct(w.y, 27) + ';width:' + pct(w.w, 48) + ';height:' + pct(w.h, 27);

  function widgetHTML(w, p) {
    return '<div class="w w-' + w.type + '" data-id="' + esc(w.id) + '" style="' + posCSS(w) + '">' + inner(w, p) + '</div>';
  }

  function pageHTML(p) { return (p.widgets || []).map(w => widgetHTML(w, p)).join(''); }
  function styleStage(el, p) {
    el.style.background = p.bg; el.style.color = p.ink;
    el.style.fontFamily = "'" + (p.font || 'Archivo') + "', system-ui, sans-serif";
  }

  function drawQR(root) {
    root.querySelectorAll('.qr[data-qr]').forEach(el => {
      if (el.dataset.done === el.dataset.qr) return;
      el.innerHTML = '';
      el.dataset.done = el.dataset.qr;
      const size = Math.max(60, Math.min(el.offsetWidth, el.offsetHeight) || 240);
      if (window.QRCode) { try { new QRCode(el, { text: el.dataset.qr, width: size, height: size, colorDark: '#000', colorLight: '#fff', correctLevel: QRCode.CorrectLevel.M }); return; } catch (e) {} }
      el.textContent = 'QR';
    });
  }

  // scale every sized element to the screen, then shrink any that overflow their widget box
  function fitText(root) {
    const k = parseFloat(getComputedStyle(root).getPropertyValue('--k')) || 1;
    root.querySelectorAll('[data-fs]').forEach(el => {
      const base = +el.dataset.fs * k, box = el.closest('.w') || el.parentElement;
      if (el.closest('.tick')) { el.style.fontSize = base + 'px'; return; }
      let f = 1; el.style.fontSize = base + 'px';
      while (f > 0.3 && (el.scrollHeight > box.clientHeight + 1 || el.scrollWidth > box.clientWidth + 1)) { f -= 0.04; el.style.fontSize = base * f + 'px'; }
    });
  }

  function tick(root) {
    const now = new Date();
    root.querySelectorAll('[data-live]').forEach(el => {
      const k = el.dataset.live;
      let v = null;
      if (k === 'clock') v = fmtTime(now, el.dataset.s === '1', el.dataset.h === '1');
      else if (k === 'date') v = fmtDate(now, el.dataset.f);
      else if (k === 'tpl') v = fill(el.dataset.tpl);
      else if (k === 'cd') { try { v = cdText(JSON.parse(el.dataset.w)); } catch (e) {} }
      if (v != null && el.textContent !== v) el.textContent = v;
    });
  }

  function refreshWeather(root, pages) {
    root.querySelectorAll('[data-live="wx"]').forEach(el => {
      const id = el.parentElement.dataset.id;
      for (const p of pages) { const w = (p.widgets || []).find(x => x.id === id); if (w) { el.innerHTML = weatherHTML(w); break; } }
    });
    fitText(root);
  }

  window.Widgets = { TYPES, G, esc, fill, pageHTML, styleStage, drawQR, fitText, posCSS, tick, refreshWeather, setVenue: v => { venue = v || {}; } };
})();
