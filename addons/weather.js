/* Built-in add-on: Weather & safety.
   - Weather and UV forecast: Open-Meteo (CC BY 4.0), straight from the browser.
     Free for non-commercial use; venues that are businesses add their Open-Meteo API key.
   - Live UV: ARPANSA. Air quality: NSW air-quality network (CC BY 3.0 AU).
     These two go through the shared data worker (or the venue's own), because
     browsers can't read them directly. */
(function () {
  'use strict';

  const SRC = {
    uv: () => 'https://uvdata.arpansa.gov.au/xml/uvvalues.xml',
    aq: p => 'https://data.airquality.nsw.gov.au/api/Data/' + p
  };

  // ARPANSA real-time UV monitoring sites (approximate coordinates).
  const UV_SITES = [
    ['Adelaide', -34.92, 138.60], ['Alice Springs', -23.70, 133.88], ['Brisbane', -27.47, 153.03],
    ['Canberra', -35.28, 149.13], ['Darwin', -12.46, 130.84], ['Emerald', -23.53, 148.16],
    ['Gold Coast', -28.02, 153.40], ['Kingston', -42.98, 147.31], ['Melbourne', -37.81, 144.96],
    ['Newcastle', -32.93, 151.78], ['Perth', -31.95, 115.86], ['Sydney', -33.87, 151.21],
    ['Townsville', -19.26, 146.82]
  ];

  let cfg = { proxy: '', lat: null, lon: null, key: '' };
  const live = { wx: null, day: null, warn: [], uv: null, aq: null, at: 0, errors: {} };
  const subs = new Set();

  function url(kind, path) {
    const p = (cfg.proxy || '').replace(/\/+$/, '');
    if (p) return p + '/' + kind + (path ? '/' + path : '');
    return SRC[kind](path || '');
  }

  async function getJSON(kind, path, body) {
    const opt = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
    const r = await fetch(url(kind, path), opt);
    if (!r.ok) throw new Error(kind + ' HTTP ' + r.status);
    return r.json();
  }

  // --- geohash -> lat/lon ---
  function geoDecode(h) {
    const B = '0123456789bcdefghjkmnpqrstuvwxyz';
    let even = true, lat = [-90, 90], lon = [-180, 180];
    for (const c of (h || '').toLowerCase()) {
      const cd = B.indexOf(c);
      if (cd < 0) return null;
      for (let m = 16; m; m >>= 1) {
        const r = even ? lon : lat;
        r[(cd & m) ? 0 : 1] = (r[0] + r[1]) / 2;
        even = !even;
      }
    }
    return { lat: (lat[0] + lat[1]) / 2, lon: (lon[0] + lon[1]) / 2 };
  }
  function dist(a, b, c, d) { // km
    const R = 6371, t = Math.PI / 180;
    const x = Math.sin((c - a) * t / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin((d - b) * t / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  // --- Open-Meteo ---
  const OM = sub => cfg.key ? 'https://customer-' + sub + '.open-meteo.com' : 'https://' + sub + '.open-meteo.com';
  const keyQ = () => cfg.key ? '&apikey=' + encodeURIComponent(cfg.key) : '';
  async function om(sub, path) { const r = await fetch(OM(sub) + path + keyQ()); if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status); return r.json(); }
  async function searchPlace(q) {
    const j = await om('geocoding-api', '/v1/search?count=8&language=en&countryCode=AU&name=' + encodeURIComponent(q));
    return (j.results || []).map(d => ({ lat: d.latitude, lon: d.longitude, name: d.name, state: d.admin1 || '', postcode: (d.postcodes || [])[0] || '' }));
  }
  const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorms', 96: 'Thunderstorms with hail', 99: 'Thunderstorms with hail' };
  const compass = d => d == null ? '' : ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(d / 22.5) % 16];
  async function loadWeather() {
    const q = '/v1/forecast?latitude=' + cfg.lat + '&longitude=' + cfg.lon + '&timezone=auto&forecast_days=1&wind_speed_unit=kmh' +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day,uv_index' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max&hourly=uv_index';
    try {
      const j = await om('api', q), c = j.current || {}, dl = j.daily || {}, h = j.hourly || {};
      const off = (j.utc_offset_seconds || 0) * 1000, toUTC = t => new Date(Date.parse(t + 'Z') - off).toISOString();
      // sun protection window: the hours today when UV is forecast at 3 or more
      const hrs = (h.time || []).map((t, k) => [t, h.uv_index[k]]).filter(x => x[1] >= 3);
      live.wx = {
        temp: c.temperature_2m, temp_feels_like: c.apparent_temperature, humidity: c.relative_humidity_2m, precip: c.precipitation,
        wind: { speed_kilometre: c.wind_speed_10m != null ? Math.round(c.wind_speed_10m) : null, direction: compass(c.wind_direction_10m) },
        gust: { speed_kilometre: c.wind_gusts_10m != null ? Math.round(c.wind_gusts_10m) : null },
        station: { name: 'Open-Meteo forecast' }, code: c.weather_code, uv: c.uv_index
      };
      live.day = {
        short_text: WMO[c.weather_code] || 'Current conditions', code: c.weather_code,
        temp_max: dl.temperature_2m_max ? Math.round(dl.temperature_2m_max[0]) : null, temp_min: dl.temperature_2m_min ? Math.round(dl.temperature_2m_min[0]) : null,
        rain: { chance: dl.precipitation_probability_max ? dl.precipitation_probability_max[0] : null },
        uv: { max_index: dl.uv_index_max ? Math.round(dl.uv_index_max[0]) : null, start_time: hrs.length ? toUTC(hrs[0][0]) : null, end_time: hrs.length ? new Date(Date.parse(toUTC(hrs[hrs.length - 1][0])) + 3600e3).toISOString() : null }
      };
      live.warn = [];
      delete live.errors.wx;
    } catch (e) { live.errors.wx = String(e.message || e); }
  }

  // --- ARPANSA UV ---
  async function loadUV(pos) {
    if (!cfg.proxy) throw new Error('no data worker');
    const site = pos ? UV_SITES.slice().sort((a, b) => dist(pos.lat, pos.lon, a[1], a[2]) - dist(pos.lat, pos.lon, b[1], b[2]))[0] : UV_SITES[11];
    try {
      const r = await fetch(url('uv'));
      if (!r.ok) throw new Error('uv HTTP ' + r.status);
      const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
      const locs = [...xml.querySelectorAll('location')];
      const want = site[0].toLowerCase();
      const el = locs.find(l => (l.getAttribute('id') || '').toLowerCase() === want) ||
                 locs.find(l => (l.getAttribute('id') || '').toLowerCase().startsWith(want.slice(0, 4)));
      if (!el) throw new Error('UV site not found');
      const v = parseFloat(el.querySelector('index') && el.querySelector('index').textContent);
      const st = (el.querySelector('status') || {}).textContent || 'ok';
      live.uv = { src: 'measured', index: isNaN(v) ? null : v, site: site[0], time: (el.querySelector('time') || {}).textContent || '', ok: /ok/i.test(st) };
      if (isNaN(v) || !/ok/i.test(st)) throw new Error('UV sensor offline');
      delete live.errors.uv;
    } catch (e) { live.errors.uv = String(e.message || e); throw e; }
  }

  // --- NSW air quality ---
  let aqSites = null;
  const fmtD = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  async function loadAQ(pos) {
    if (!pos) return;
    if (!cfg.proxy) throw new Error('no data worker');
    try {
      if (!aqSites) aqSites = await getJSON('aq', 'get_SiteDetails');
      // the published guide has lat/lon swapped in places, so accept either
      const pts = aqSites.map(s => {
        let la = +s.Latitude, lo = +s.Longitude;
        if (la > 0 && lo < 0) [la, lo] = [lo, la];
        return { id: s.Site_Id, name: s.SiteName, d: dist(pos.lat, pos.lon, la, lo) };
      }).filter(s => isFinite(s.d)).sort((a, b) => a.d - b.d);
      const site = pts[0];
      if (!site || site.d > 60) throw new Error('no NSW monitor within 60 km');
      const now = new Date(), y = new Date(now - 864e5), t = new Date(+now + 864e5);
      const rows = await getJSON('aq', 'get_Observations', {
        Parameters: ['PM2.5', 'PM10', 'OZONE', 'NO2'], Sites: [site.id],
        StartDate: fmtD(y), EndDate: fmtD(t),
        Categories: ['Averages'], SubCategories: ['Hourly'], Frequency: ['Hourly average']
      });
      const latest = {};
      for (const r of rows || []) {
        const code = r.Parameter && r.Parameter.ParameterCode || r.Parameter;
        const k = r.Date + 'T' + String(r.Hour).padStart(2, '0');
        if (r.Value == null) continue;
        if (!latest[code] || latest[code].k < k) latest[code] = { k, v: r.Value, cat: r.AirQualityCategory, units: r.Parameter && r.Parameter.Units };
      }
      const order = ['Good', 'Fair', 'Poor', 'Very poor', 'Extremely poor', 'Hazardous'];
      const rank = c => order.findIndex(o => o.toLowerCase() === String(c || '').toLowerCase());
      let worst = null, by = null;
      for (const [code, x] of Object.entries(latest)) if (rank(x.cat) > rank(worst)) { worst = x.cat; by = code; }
      if (!worst) throw new Error('no current readings');
      live.aq = { src: 'measured', site: site.name, cat: worst, by, values: latest, rank: rank(worst) };
      delete live.errors.aq;
    } catch (e) { live.errors.aq = String(e.message || e); throw e; }
  }

  // --- modelled fallbacks (Open-Meteo), used when there's no data worker or a measured source fails ---
  // NSW air quality categories for 1-hour averages (µg/m³; ozone and NO2 converted from pphm at 25 °C)
  const AQC = [['PM2.5', 'pm2_5', [25, 50, 100, 300]], ['PM10', 'pm10', [50, 100, 200, 600]],
               ['OZONE', 'ozone', [131, 196, 294, 392]], ['NO2', 'nitrogen_dioxide', [150, 226, 338, 451]]];
  const CATS = ['Good', 'Fair', 'Poor', 'Very poor', 'Extremely poor'];
  async function modelAQ(pos) {
    const j = await om('air-quality-api', '/v1/air-quality?latitude=' + pos.lat + '&longitude=' + pos.lon + '&timezone=auto&current=pm2_5,pm10,ozone,nitrogen_dioxide');
    const c = j.current || {}; let rank = -1, by = null; const values = {};
    for (const [name, key, b] of AQC) {
      const v = c[key]; if (v == null) continue;
      const r = b.filter(x => v >= x).length; values[name] = { v, cat: CATS[r] };
      if (r > rank) { rank = r; by = name; }
    }
    if (rank < 0) throw new Error('no modelled air quality');
    live.aq = { src: 'modelled', site: 'CAMS model', cat: CATS[rank], by, values, rank };
  }
  function modelUV() {
    const v = live.wx && live.wx.uv;
    live.uv = v == null ? null : { src: 'modelled', index: v, site: 'forecast', ok: true };
  }

  async function refresh() {
    if (cfg.lat == null || cfg.lon == null) { live.errors.wx = 'No weather location set'; return; }
    const pos = { lat: cfg.lat, lon: cfg.lon };
    await loadWeather();
    await Promise.all([
      loadUV(pos).catch(() => modelUV()),
      loadAQ(pos).catch(() => modelAQ(pos).catch(e => { live.errors.aq = String(e.message || e); live.aq = null; }))
    ]);
    live.at = Date.now();
    try { localStorage.setItem('vs-live', JSON.stringify(live)); } catch (e) {}
    emit();
  }
  function emit() { subs.forEach(f => { try { f(live); } catch (e) { console.error(e); } }); }

  function configure(c) {
    let lat = c.lat, lon = c.lon;
    if ((lat == null || lat === '') && c.geohash) { const g = geoDecode(c.geohash); if (g) { lat = g.lat; lon = g.lon; } } // older setups
    cfg = { proxy: c.proxy || '', lat: lat === '' || lat == null ? null : +lat, lon: lon === '' || lon == null ? null : +lon, key: c.key || '' };
  }

  async function test(proxy) {
    if (proxy !== undefined) cfg.proxy = proxy;
    const out = [];
    const t = async (name, f) => { try { await f(); out.push([name, true, 'OK']); } catch (e) { out.push([name, !!e.ok, String(e.message || e)]); } };
    if (cfg.proxy) await t('Data worker', async () => { const r = await fetch(cfg.proxy.replace(/\/+$/, '') + '/status'); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); throw Object.assign(new Error(j.used + ' of ' + j.limit + ' requests used today'), { ok: true }); });
    else out.push(['Data worker', true, 'None set, so UV and air quality are modelled by Open-Meteo. Add a worker for measured readings']);
    await t('Open-Meteo air quality (modelled)', () => om('air-quality-api', '/v1/air-quality?latitude=-33.87&longitude=151.21&current=pm2_5'));
    await t('Open-Meteo weather', () => om('api', '/v1/forecast?latitude=-33.87&longitude=151.21&current=temperature_2m'));
    if (cfg.proxy) {
      await t('ARPANSA UV (measured)', async () => { const r = await fetch(url('uv')); if (!r.ok) throw new Error('HTTP ' + r.status); });
      await t('NSW air quality (measured)', () => getJSON('aq', 'get_SiteDetails'));
    }
    return out;
  }

  // restore last good data so a screen isn't blank after a reload
  try { Object.assign(live, JSON.parse(localStorage.getItem('vs-live')) || {}); } catch (e) {}

  // ---------- Safety advice ----------
  const uvCat = i => i == null ? '' : i < 3 ? 'Low' : i < 6 ? 'Moderate' : i < 8 ? 'High' : i < 11 ? 'Very high' : 'Extreme';
  const tm = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(':00', ''); };

  // Editable temperature and UV levels. sev: 0 info, 1 take care, 2 caution, 3 danger.
  // Temperature levels trigger "at or above" (heat) or "at or below" (cold) their value.
  const DEFAULT_SAFETY = {
    tempBasis: 'feels',
    temp: [
      { dir: 'above', at: 26, name: 'Warm', sev: 0, action: '', tips: 'Drink plenty of water\nStay Zooper Doopered\nRest in the shade' },
      { dir: 'above', at: 30, name: 'Hot', sev: 1, action: 'Keep water handy and take breaks in the shade.', tips: 'Drink plenty of water\nStay Zooper Doopered\nRest in the shade\nWear light, loose clothes' },
      { dir: 'above', at: 35, name: 'Very hot', sev: 2, action: 'Drink water every 15–20 minutes, take shade breaks and watch each other for dizziness or cramps.', tips: 'Drink water every 15 minutes\nStay Zooper Doopered\nStay in the shade\nCheck on each other' },
      { dir: 'above', at: 40, name: 'Extreme heat', sev: 3, action: 'Reschedule heavy work, rest in cool shade often, and call 000 for confusion, collapse or hot dry skin.', tips: 'Stay indoors if you can\nDrink water constantly\nStay Zooper Doopered\nCheck on each other' },
      { dir: 'below', at: 8, name: 'Cold', sev: 1, action: 'Dress in layers and take warm breaks.', tips: 'Wear layers\nGrab a warm drink' }
    ],
    uv: [
      { at: 3, name: 'Moderate', sev: 1, action: 'Sun protection needed: hat, sunscreen and sunnies outdoors.', tips: 'Avoid direct sun\nWear a hat\nApply sunscreen\nPop on sunnies' },
      { at: 6, name: 'High', sev: 1, action: 'Sunscreen every 2 hours, hat and sunnies, and seek shade.', tips: 'Avoid direct sun\nWear a hat\nApply sunscreen\nPop on sunnies' },
      { at: 8, name: 'Very high', sev: 2, action: 'SPF50+ sunscreen every 2 hours, broad-brim hat, shirt, sunnies and shade.', tips: 'Avoid direct sun\nWear a broad-brim hat\nSPF50+ sunscreen\nCover up' },
      { at: 11, name: 'Extreme', sev: 3, action: 'Avoid the sun in the middle of the day. Slip, slop, slap, seek and slide.', tips: 'Stay out of the sun\nWear a broad-brim hat\nSPF50+ sunscreen\nCover up' }
    ]
  };
  const lc = t => /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
  const lines = t => String(t || '').split('\n').map(v => v.trim()).filter(Boolean);
  // the highest heat level reached, or the coldest cold level reached
  function matchTemp(v, levels) {
    if (v == null) return null;
    const up = levels.filter(l => l.dir !== 'below' && v >= +l.at).sort((a, b) => b.at - a.at)[0];
    const dn = levels.filter(l => l.dir === 'below' && v <= +l.at).sort((a, b) => a.at - b.at)[0];
    return up || dn || null;
  }
  const matchUV = (v, levels) => v == null ? null : levels.filter(l => v >= +l.at).sort((a, b) => b.at - a.at)[0] || null;

  function safety(L, R) {
    R = R || DEFAULT_SAFETY;
    const a = [], tips = [];
    const add = (lv, icon, text) => a.push({ lv, icon, text });
    const w = L.wx || {}, d = L.day || {};
    const temp = w.temp, feels = w.temp_feels_like != null ? w.temp_feels_like : w.temp;
    const rh = w.humidity;
    const gust = Math.max(w.gust && w.gust.speed_kilometre || 0, w.wind && w.wind.speed_kilometre || 0);
    const uvNow = L.uv && L.uv.index, uvMax = d.uv && d.uv.max_index;
    // with no live UV reading, use today's forecast peak while BoM's sun-protection window is on
    const inWin = d.uv && d.uv.start_time && Date.now() >= Date.parse(d.uv.start_time) && Date.now() <= Date.parse(d.uv.end_time);
    const uvVal = uvNow != null ? uvNow : inWin ? uvMax : null;

    if (d.code >= 95) add(3, '⛈', 'Thunderstorms: move everyone indoors, stop outdoor and elevated work, and check BoM warnings.');
    for (const x of (L.warn || [])) {
      const t = x.short_title || x.title || 'Weather warning';
      add(/severe|thunder|fire|flood|cyclone|extreme|heat/i.test(t) ? 3 : 2, '⚠', t + ' — follow BoM and emergency service advice.');
    }
    const tv = R.tempBasis === 'air' ? temp : feels;
    const tl = matchTemp(tv, R.temp || []);
    if (tl) {
      if (tl.action) add(+tl.sev || 0, tl.dir === 'below' ? '🧥' : '🌡', tl.name + ': ' + lc(tl.action));
      lines(tl.tips).forEach(t => tips.push(['heat', t, tl.dir === 'below' ? 'cold' : 'heat']));
    }
    const ul = matchUV(uvVal, R.uv || []);
    if (ul) {
      if (ul.action) add(+ul.sev || 0, '☀', 'UV ' + ul.name.toLowerCase() + ': ' + lc(ul.action));
      lines(ul.tips).forEach(t => tips.push(['sun', t]));
    } else if (uvMax >= 3 && d.uv && d.uv.start_time && !inWin && Date.now() < Date.parse(d.uv.start_time)) {
      add(0, '☀', 'Sun protection needed ' + tm(d.uv.start_time) + '–' + tm(d.uv.end_time) + ' (UV peaks at ' + uvMax + ').');
    }
    if (rh != null && temp != null) {
      if (rh >= 70 && temp >= 26) add(1, '💧', 'Humid: sweat cools you less, so slow the pace and rest more often.');
      if (rh <= 20 && temp >= 30) add(1, '🔥', 'Very dry: higher fire risk, so no sparks or open flames outdoors.');
    }
    if (gust >= 75) add(3, '💨', 'Damaging gusts: keep people clear of marquees and temporary structures, and stop all work at height.');
    else if (gust >= 45) add(2, '💨', 'Strong gusts: stop elevating-work-platform use (many are rated to 45 km/h), lower banners and flags, secure A-frames and umbrellas.');
    else if (gust >= 30) add(1, '💨', 'Breezy: secure loose signs, umbrellas, bins and banners.');
    if (d.fire_danger && /high|extreme|catastrophic/i.test(d.fire_danger)) {
      const fd = d.fire_danger;
      add(/catastrophic/i.test(fd) ? 3 : /extreme/i.test(fd) ? 2 : 1, '🔥', 'Fire danger ' + fd + ': no hot work outdoors and know the evacuation plan.');
    }
    if (d.rain && d.rain.chance >= 60) add(1, '☔', 'Rain likely (' + d.rain.chance + '%): wet-floor signs at entries and watch for slip hazards.');
    const aq = L.aq;
    if (aq && aq.rank >= 4) add(3, '😷', 'Air quality ' + aq.cat.toLowerCase() + ': move activities indoors, close doors and windows; P2 masks for essential outdoor work.');
    else if (aq && aq.rank === 3) add(2, '😷', 'Air quality very poor: everyone should cut back outdoor exertion; sensitive people stay indoors.');
    else if (aq && aq.rank === 2) add(1, '😷', 'Air quality poor: people with asthma, heart or lung conditions should limit strenuous outdoor activity.');

    a.sort((x, y) => y.lv - x.lv);
    const level = a.reduce((m, x) => Math.max(m, x.lv), 0);
    if (!a.length) add(0, '✓', 'Conditions are comfortable. No special precautions right now.');
    return { level, label: ['All good', 'Take care', 'Caution', 'Danger'][level], items: a, tips: [...new Map(tips.map(t => [t[1].toLowerCase(), t])).values()], temp: tl, uv: ul };
  }


  // ---------- register as an add-on ----------
  const LV = ['#2e9e5b', '#f2c230', '#ff8a1f', '#e5322d'];
  function weatherHTML(w, ctx) {
    const esc = ctx.esc, fmtTime = ctx.fmtTime, fill = ctx.fill;
    const safetyRules = (ctx.addonSettings('weather').safety);
    const L = live, x = L.wx, d = L.day || {}, s = safety(L, safetyRules);
    if (!x) {
      const why = L.errors && (L.errors.bom || '');
      return '<div class="wx-empty"><b>Weather unavailable</b><span>' + esc(why || 'Loading weather…') + '</span></div>';
    }
    const tiles = [];
    const tile = (k, big, small, lv) => tiles.push('<div class="wx-t"' + (lv != null ? ' style="--lv:' + LV[lv] + '"' : '') + '><span class="k">' + k + '</span><b>' + big + '</b><span>' + small + '</span></div>');
    if (w.tTemp) tile('Temperature', x.temp != null ? Math.round(x.temp) + '°' : '–', (s.temp ? esc(s.temp.name) + ' · ' : '') + 'Feels ' + (x.temp_feels_like != null ? Math.round(x.temp_feels_like) + '°' : '–') + (d.temp_max != null ? ' · max ' + d.temp_max + '°' : ''), s.temp && s.temp.sev > 0 ? +s.temp.sev : null);
    if (w.tHum) tile('Humidity', x.humidity != null ? x.humidity + '%' : '–', x.precip ? x.precip + ' mm rain now' : 'Relative');
    if (w.tWind) { const g = x.gust && x.gust.speed_kilometre; tile('Wind', (x.wind && x.wind.speed_kilometre != null ? x.wind.speed_kilometre : '–') + '<small> km/h</small>', ((x.wind && x.wind.direction) || '') + (g ? ' · gusts ' + g : ''), g >= 75 ? 3 : g >= 45 ? 2 : g >= 30 ? 1 : null); }
    if (w.tUV) {
      const u = L.uv && L.uv.index != null ? L.uv.index : null;
      const lv = u == null ? null : u >= 11 ? 3 : u >= 8 ? 2 : u >= 3 ? 1 : 0;
      tile('UV', u != null ? u.toFixed(0) : (d.uv && d.uv.max_index != null ? d.uv.max_index : '–'), (s.uv ? esc(s.uv.name) : u != null ? uvCat(u) : 'Max today') + (u != null && d.uv && d.uv.max_index ? ' · max ' + d.uv.max_index : '') + (L.uv && L.uv.src === 'modelled' ? ' · forecast' : ''), s.uv ? +s.uv.sev : lv);
    }
    if (w.tAQ) {
      const a = L.aq;
      if (a && a.cat) tile('Air quality', esc(a.cat), 'Main: ' + esc(a.by === 'OZONE' ? 'Ozone' : a.by || '–') + (a.src === 'modelled' ? ' · modelled' : ''), [0, 0, 1, 2, 3, 3][a.rank] != null ? [0, 0, 1, 2, 3, 3][a.rank] : null);
      else tile('Air quality', '–', L.errors && L.errors.aq ? 'Unavailable' : 'Loading');
    }
    const tips = w.tips && s.tips.length ? '<ul class="wx-tips">' + s.tips.map(([k, t, c]) => '<li class="' + (c || k) + '">' + esc(t) + '</li>').join('') + '</ul>' : '';
    const acts = w.actions ? '<ol class="wx-a">' + s.items.slice(0, tips ? 4 : 5).map(i => '<li style="--lv:' + LV[i.lv] + '"><i>' + i.icon + '</i>' + esc(i.text) + '</li>').join('') + '</ol>' : '';
    const upd = L.at ? new Date(L.at) : null;
    const src = 'Weather: Open-Meteo.com (CC BY 4.0)' + (L.uv ? (L.uv.src === 'measured' ? ' · UV: ARPANSA ' + esc(L.uv.site) + ' (measured, indicative only)' : ' · UV: Open-Meteo forecast') : '') + (L.aq ? (L.aq.src === 'measured' ? ' · Air: NSW ' + esc(L.aq.site) + ' (measured)' : ' · Air: CAMS via Open-Meteo (modelled)') : '') + (upd ? ' · updated ' + fmtTime(upd) : '');
    return '<div class="wx"><div class="wx-h"><div><span class="k">' + esc(fill('{city}') || 'Now') + '</span><h2>' + esc(d.short_text || 'Current conditions') + '</h2></div>' +
      '<div class="wx-s" style="--lv:' + LV[s.level] + '">' + s.label + '</div></div>' +
      '<div class="wx-ts n' + tiles.length + '">' + tiles.join('') + '</div>' + tips + acts + '<div class="wx-f">' + src + '</div></div>';
  }


  VenueScroller.addon({
    id: 'weather',
    name: 'Weather & safety',
    version: '1.0.0',
    // publishes ctx.data('weather') every 10 minutes for any widget to use
    data: {
      id: 'weather', every: 600,
      async fetch(ctx) {
        const st = ctx.addonSettings('weather');
        configure({ lat: ctx.venue.lat, lon: ctx.venue.lon, geohash: ctx.venue.geohash, proxy: ctx.venue.proxy || ctx.sharedProxy, key: st.openMeteoKey });
        await refresh(); return live;
      }
    },
    vars: { temp: () => live.wx && live.wx.temp != null ? Math.round(live.wx.temp) + '°' : '–' },
    // keep safety levels with the add-on's settings; move them from older setups
    normalise(c) {
      const st = c.addonSettings.weather = c.addonSettings.weather || {};
      if (!st.safety && c.settings.safety) st.safety = c.settings.safety;
      delete c.settings.safety;
      const sd = JSON.parse(JSON.stringify(DEFAULT_SAFETY));
      st.safety = Object.assign(sd, st.safety);
      if (!Array.isArray(st.safety.temp)) st.safety.temp = sd.temp;
      if (!Array.isArray(st.safety.uv)) st.safety.uv = sd.uv;
      c.pages.forEach(p => p.widgets.forEach(x => { delete x.heatTips; delete x.uvTips; }));
    },
    widgets: {
      weather: {
        label: 'Weather & safety', uses: ['weather'],
        defaults: { w: 46, h: 22, size: 34, tTemp: true, tHum: true, tWind: true, tUV: true, tAQ: true, actions: true, tips: true, color: '' },
        fields: [['size', 'Text size (px)', 'num'], ['tTemp', 'Temperature', 'chk'], ['tHum', 'Humidity', 'chk'], ['tWind', 'Wind', 'chk'], ['tUV', 'UV', 'chk'], ['tAQ', 'Air quality', 'chk'], ['actions', 'Safety actions', 'chk'], ['tips', 'Temperature & sun tips', 'chk'], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => '<div class="wxw" data-fs="' + (+w.size || 30) + '" style="font-size:calc(var(--k) * ' + (+w.size || 30) + 'px);color:' + ctx.esc(w.color || p.ink) + ';--acc:' + ctx.esc(p.accent) + '">' + weatherHTML(w, ctx) + '</div>'
      }
    },
    templates: { weather: { name: 'Weather & safety', make: W => [W('weather', 1, 1, 46, 25)] } }
  });

  window.LiveData = { configure, refresh, test, searchPlace, subscribe: f => subs.add(f), get: () => live, safety, DEFAULT_SAFETY, uvCat, geoDecode, tm };
})();
