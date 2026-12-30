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
    const q = '/v1/forecast?latitude=' + cfg.lat + '&longitude=' + cfg.lon + '&timezone=auto&forecast_days=2&wind_speed_unit=kmh' +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day,uv_index' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max&hourly=uv_index,precipitation_probability';
    try {
      const j = await om('api', q), c = j.current || {}, dl = j.daily || {}, h = j.hourly || {};
      const off = (j.utc_offset_seconds || 0) * 1000, toUTC = t => new Date(Date.parse(t + 'Z') - off).toISOString();
      // sun protection window: the hours today when UV is forecast at 3 or more
      const today = String(c.time || (h.time || [])[0] || '').slice(0, 10);
      const hrs = (h.time || []).map((t, k) => [t, h.uv_index[k]]).filter(x => x[0].slice(0, 10) === today && x[1] >= 3);
      // highest chance of rain over this hour and the next two (hourly list continues into tomorrow)
      const from = (h.time || []).findIndex(t => t >= String(c.time || '').slice(0, 13) + ':00'), soon = from < 0 || !h.precipitation_probability ? [] : h.precipitation_probability.slice(from, from + 3).filter(x => x != null);
      live.wx = {
        temp: c.temperature_2m, temp_feels_like: c.apparent_temperature, humidity: c.relative_humidity_2m, precip: c.precipitation,
        wind: { speed_kilometre: c.wind_speed_10m != null ? Math.round(c.wind_speed_10m) : null, direction: compass(c.wind_direction_10m), deg: c.wind_direction_10m },
        gust: { speed_kilometre: c.wind_gusts_10m != null ? Math.round(c.wind_gusts_10m) : null },
        station: { name: 'Open-Meteo forecast' }, code: c.weather_code, uv: c.uv_index, isDay: c.is_day !== 0
      };
      live.day = {
        short_text: WMO[c.weather_code] || 'Current conditions', code: c.weather_code,
        temp_max: dl.temperature_2m_max ? Math.round(dl.temperature_2m_max[0]) : null, temp_min: dl.temperature_2m_min ? Math.round(dl.temperature_2m_min[0]) : null,
        rain: { chance: dl.precipitation_probability_max ? dl.precipitation_probability_max[0] : null, soon: soon.length ? Math.max(...soon) : null },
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
      if (!aqSites) { try { aqSites = JSON.parse(localStorage.getItem('vs-aqsites')); } catch (e) {} }
      if (!aqSites) { aqSites = await getJSON('aq', 'get_SiteDetails'); try { localStorage.setItem('vs-aqsites', JSON.stringify(aqSites)); } catch (e) {} } // station list rarely changes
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
    live.at = Date.now(); live.pos = pos.lat + ',' + pos.lon + ',' + (cfg.key ? 'k' : '') + (cfg.proxy || '');
    try { localStorage.setItem('vs-live', JSON.stringify(live)); } catch (e) {}
  }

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
  const tm = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(/\s?([ap])\.?m\.?/i, (m, x) => x.toLowerCase() + 'm'); };

  // Editable temperature and UV levels. sev: 0 info, 1 take care, 2 caution, 3 danger.
  // Temperature levels trigger "at or above" (heat) or "at or below" (cold) their value.
  // Sources: Cancer Council SunSmart (UV 3+: slip, slop, slap, seek, slide; SPF50/50+, reapply every 2 hours),
  // SafeWork NSW / Comcare (about 200 ml of water every 15–20 minutes when working in heat),
  // NSW Health / Queensland Health (heat stroke signs; call 000).
  const DEFAULT_SAFETY = {
    tempBasis: 'feels',
    temp: [
      { dir: 'above', at: 26, name: 'Warm', sev: 0, action: '', tips: "Drink water regularly\nStay Zooper Doopered\nRest in the shade" },
      { dir: 'above', at: 30, name: 'Hot', sev: 1, action: "Drink water regularly, even if you're not thirsty, and take breaks in the shade.", tips: "Drink water regularly\nStay Zooper Doopered\nRest in the shade\nWear light, loose clothes" },
      { dir: 'above', at: 35, name: 'Very hot', sev: 2, action: "Drink a cup of water every 15–20 minutes, take shade breaks and watch each other for dizziness, headache or cramps.", tips: "A cup of water every 15–20 min\nStay Zooper Doopered\nStay in the shade\nCheck on each other" },
      { dir: 'above', at: 40, name: 'Extreme heat', sev: 3, action: "Reschedule heavy work and rest somewhere cool. Call 000 for confusion, slurred speech, fainting or collapse.", tips: "Stay somewhere cool\nA cup of water every 15–20 min\nStay Zooper Doopered\nCheck on each other" },
      { dir: 'below', at: 8, name: 'Cold', sev: 1, action: 'Dress in layers and take warm breaks.', tips: 'Wear layers\nGrab a warm drink' }
    ],
    uv: [
      { at: 3, name: 'Moderate', sev: 1, action: "Sun protection needed: slip, slop, slap, seek and slide. SPF50+ sunscreen, reapplied every 2 hours.", tips: "Slip on a shirt\nSlop on SPF50+\nSlap on a hat\nSeek shade\nSlide on sunnies" },
      { at: 6, name: 'High', sev: 1, action: "Slip, slop, slap, seek and slide. Reapply SPF50+ every 2 hours and after sweating.", tips: "Slip on a shirt\nSlop on SPF50+\nSlap on a broad-brim hat\nSeek shade\nSlide on sunnies" },
      { at: 8, name: 'Very high', sev: 2, action: "Limit time in the sun, keep to shade, and use all five steps with SPF50+ every 2 hours.", tips: "Limit time in the sun\nSlop on SPF50+\nSlap on a broad-brim hat\nSeek shade\nCover up" },
      { at: 11, name: 'Extreme', sev: 3, action: "Stay out of the sun in the middle of the day if you can. Outdoors, use all five steps with SPF50+ every 2 hours.", tips: "Stay out of the sun\nSlop on SPF50+\nSlap on a broad-brim hat\nSeek shade\nCover up" }
    ]
  };
  // earlier default wording, upgraded automatically where a venue never changed it
  const OLD_TEXT = {"Drink plenty of water\nStay Zooper Doopered\nRest in the shade": "Drink water regularly\nStay Zooper Doopered\nRest in the shade", "Keep water handy and take breaks in the shade.": "Drink water regularly, even if you're not thirsty, and take breaks in the shade.", "Drink plenty of water\nStay Zooper Doopered\nRest in the shade\nWear light, loose clothes": "Drink water regularly\nStay Zooper Doopered\nRest in the shade\nWear light, loose clothes", "Drink water every 15–20 minutes, take shade breaks and watch each other for dizziness or cramps.": "Drink a cup of water every 15–20 minutes, take shade breaks and watch each other for dizziness, headache or cramps.", "Drink water every 15 minutes\nStay Zooper Doopered\nStay in the shade\nCheck on each other": "A cup of water every 15–20 min\nStay Zooper Doopered\nStay in the shade\nCheck on each other", "Reschedule heavy work, rest in cool shade often, and call 000 for confusion, collapse or hot dry skin.": "Reschedule heavy work and rest somewhere cool. Call 000 for confusion, slurred speech, fainting or collapse.", "Stay indoors if you can\nDrink water constantly\nStay Zooper Doopered\nCheck on each other": "Stay somewhere cool\nA cup of water every 15–20 min\nStay Zooper Doopered\nCheck on each other", "Sun protection needed: hat, sunscreen and sunnies outdoors.": "Sun protection needed: slip, slop, slap, seek and slide. SPF50+ sunscreen, reapplied every 2 hours.", "Sunscreen every 2 hours, hat and sunnies, and seek shade.": "Slip, slop, slap, seek and slide. Reapply SPF50+ every 2 hours and after sweating.", "SPF50+ sunscreen every 2 hours, broad-brim hat, shirt, sunnies and shade.": "Limit time in the sun, keep to shade, and use all five steps with SPF50+ every 2 hours.", "Take extra care: limit time in the sun, keep to shade, and use all five steps with SPF50+ every 2 hours.": "Limit time in the sun, keep to shade, and use all five steps with SPF50+ every 2 hours.", "Avoid direct sun\nWear a broad-brim hat\nSPF50+ sunscreen\nCover up": "Limit time in the sun\nSlop on SPF50+\nSlap on a broad-brim hat\nSeek shade\nCover up", "Avoid the sun in the middle of the day. Slip, slop, slap, seek and slide.": "Stay out of the sun in the middle of the day if you can. Outdoors, use all five steps with SPF50+ every 2 hours.", "Stay out of the sun\nWear a broad-brim hat\nSPF50+ sunscreen\nCover up": "Stay out of the sun\nSlop on SPF50+\nSlap on a broad-brim hat\nSeek shade\nCover up"};
  const OLD_UV_TIPS = 'Avoid direct sun\nWear a hat\nApply sunscreen\nPop on sunnies'; // used by two UV levels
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
    }
    if (gust >= 75) add(3, '💨', 'Damaging gusts: keep people clear of marquees and temporary structures, and stop all work at height.');
    else if (gust >= 45) add(2, '💨', 'Strong gusts: lower elevating work platforms (the outdoor limit is 45 km/h at the platform), take down banners and flags, secure A-frames and umbrellas.');
    else if (gust >= 35) add(1, '💨', 'Gusty: wind at height is stronger than at ground level, so check the EWP\'s wind rating before going up. Indoor-only EWPs can\'t be used outside.');
    else if (gust >= 30) add(1, '💨', 'Breezy: secure loose signs, umbrellas, bins and banners.');
    if (d.fire_danger && /high|extreme|catastrophic/i.test(d.fire_danger)) {
      const fd = d.fire_danger;
      add(/catastrophic/i.test(fd) ? 3 : /extreme/i.test(fd) ? 2 : 1, '🔥', 'Fire danger ' + fd + ': no hot work outdoors and know the evacuation plan.');
    }
    if (d.rain && d.rain.chance >= 60) add(1, '☔', 'Rain likely (' + d.rain.chance + '%): wet-floor signs at entries and watch for slip hazards.');
    const aq = L.aq;
    if (aq && aq.rank >= 4) add(3, '😷', 'Air quality ' + aq.cat.toLowerCase() + ': everyone should stay indoors with windows and doors closed. Essential outdoor work needs a properly fitted P2 mask.');
    else if (aq && aq.rank === 3) add(2, '😷', 'Air quality very poor: everyone should cut back outdoor activity. People with heart or lung conditions, over 65s, children and pregnant women should stay indoors.');
    else if (aq && aq.rank === 2) add(1, '😷', 'Air quality poor: people with heart or lung conditions (including asthma), over 65s, children and pregnant women should reduce outdoor activity.');

    a.sort((x, y) => y.lv - x.lv);
    const level = a.reduce((m, x) => Math.max(m, x.lv), 0);
    if (!a.length) add(0, '✓', 'Conditions are comfortable. No special precautions right now.');
    return { level, label: ['All good', 'Take care', 'Caution', 'Danger'][level], items: a, tips: (() => { const u = [...new Map(tips.map(t => [t[1].toLowerCase(), t])).values()], h = u.filter(t => t[0] !== 'sun'), sn = u.filter(t => t[0] === 'sun'), out = []; for (let i = 0; i < Math.max(h.length, sn.length); i++) { if (h[i]) out.push(h[i]); if (sn[i]) out.push(sn[i]); } return out; })(), temp: tl, uv: ul };
  }


  // ---------- register as an add-on ----------
  const LV = ['#2e9e5b', '#f2c230', '#ff8a1f', '#e5322d'];
  // ================= Visual design =================
  // Weather-matched sky, big temperature with a drawn icon, four gauges, then tips and actions.
  const SVG = (vb, body) => '<svg viewBox="' + vb + '" aria-hidden="true">' + body + '</svg>';
  const SUN = (cx, cy, r) => '<g fill="#ffd23f">' + Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return '<rect x="' + (cx - 2.2) + '" y="' + (cy - r - 9) + '" width="4.4" height="7" rx="2.2" transform="rotate(' + (i * 45) + ' ' + cx + ' ' + cy + ')"/>'; }).join('') + '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '"/></g>';
  const MOON = (cx, cy, r) => '<path fill="#f3efe0" d="M' + (cx + r * .35) + ' ' + (cy - r) + 'a' + r + ' ' + r + ' 0 1 0 ' + (r * .65) + ' ' + (r * 1.55) + 'a' + (r * .85) + ' ' + (r * .85) + ' 0 0 1 -' + (r * .65) + ' -' + (r * 1.55) + 'z"/>';
  const CLOUD = (dx, dy, c) => '<path fill="' + c + '" transform="translate(' + dx + ' ' + dy + ')" d="M18 46h30a11 11 0 0 0 0-22 15 15 0 0 0-28-4A12 12 0 0 0 18 46z"/>';
  function icon(code, day) {
    const sky = day ? SUN(26, 24, 11) : MOON(24, 24, 12);
    if (code == null || code <= 1) return SVG('0 0 64 64', day ? SUN(32, 32, 14) : MOON(30, 32, 16));
    if (code === 2) return SVG('0 0 64 64', sky + CLOUD(4, 6, '#f4f6f9'));
    if (code === 3) return SVG('0 0 64 64', CLOUD(-6, -2, '#c9d1db') + CLOUD(4, 6, '#eef1f5'));
    if (code === 45 || code === 48) return SVG('0 0 64 64', CLOUD(0, -4, '#dfe4ea') + '<g stroke="#dfe4ea" stroke-width="4" stroke-linecap="round"><path d="M12 50h40M18 58h30"/></g>');
    if (code >= 95) return SVG('0 0 64 64', CLOUD(0, -6, '#b9c2d0') + '<path fill="#ffd23f" d="M30 40h9l-5 9h7L27 63l4-11h-6z"/>');
    if (code >= 71 && code <= 86 && !(code >= 80 && code <= 82)) return SVG('0 0 64 64', CLOUD(0, -6, '#eef1f5') + '<g fill="#fff"><circle cx="22" cy="50" r="3"/><circle cx="34" cy="56" r="3"/><circle cx="46" cy="50" r="3"/></g>');
    return SVG('0 0 64 64', (code >= 80 ? sky : '') + CLOUD(0, -6, '#dfe4ea') + '<g stroke="#7cc4ff" stroke-width="4" stroke-linecap="round"><path d="M22 46l-4 9M34 46l-4 9M46 46l-4 9"/></g>');
  }
  function sky(code, day) {
    if (!day) return 'linear-gradient(165deg,#081430 0%,#13285a 60%,#2a3f78 100%)';
    if (code >= 95) return 'linear-gradient(165deg,#191230 0%,#33264f 55%,#4b3a6b 100%)';
    if (code >= 51) return 'linear-gradient(165deg,#1b2a3f 0%,#2f4561 55%,#4b6383 100%)';
    if (code === 45 || code === 48) return 'linear-gradient(165deg,#4e5965 0%,#6f7b88 60%,#8f99a4 100%)';
    if (code === 3) return 'linear-gradient(165deg,#33404f 0%,#4f6074 60%,#6e8096 100%)';
    if (code === 2) return 'linear-gradient(165deg,#155aa8 0%,#3a7fc4 60%,#79a9d6 100%)';
    return 'linear-gradient(165deg,#0d55b8 0%,#2f86d6 55%,#f0a64a 135%)';
  }
  const AI = { '⚠': 'warn', '🌡': 'heat', '🧥': 'cold', '💧': 'drop', '🔥': 'fire', '💨': 'wind', '☀': 'sun', '⛈': 'storm', '☔': 'rain', '😷': 'air', '✓': 'ok' };
  const GLYPH = {
    warn: '<path d="M12 3 2 21h20L12 3z" fill="currentColor"/><path d="M12 9v5M12 17v.5" stroke="#000" stroke-width="2.2" stroke-linecap="round"/>',
    heat: '<path d="M10 4a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z" fill="currentColor"/>',
    cold: '<path d="M12 2v20M3.5 7l17 10M20.5 7l-17 10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    drop: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z" fill="currentColor"/>',
    fire: '<path d="M12 2s5 5 5 10a5 5 0 0 1-10 0c0-2 1-4 2-5 0 2 1 3 2 3 0-4 1-6 1-8z" fill="currentColor"/>',
    wind: '<path d="M3 9h12a3 3 0 1 0-3-3M3 15h16a3 3 0 1 1-3 3" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>',
    sun: '<circle cx="12" cy="12" r="5" fill="currentColor"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    storm: '<path d="M13 2 5 14h6l-2 8 8-12h-6z" fill="currentColor"/>',
    rain: '<path d="M7 4l-3 7M13 4l-3 7M19 4l-3 7M9 13l-3 7M15 13l-3 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    air: '<path d="M4 8h11M4 12h16M4 16h9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    ok: '<path d="M4 12l5 5L20 6" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/>'
  };
  const glyph = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (GLYPH[k] || GLYPH.ok) + '</svg>';
  const UVC = ['#3ea72d', '#fff300', '#f18b00', '#e53210', '#b567a4']; // WHO UV colours
  const uvColour = v => UVC[v < 3 ? 0 : v < 6 ? 1 : v < 8 ? 2 : v < 11 ? 3 : 4];
  const arc = (a0, a1, r) => { const p = a => [100 + r * Math.cos(Math.PI * (1 - a)), 100 - r * Math.sin(Math.PI * (1 - a))]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return 'M' + x0.toFixed(1) + ' ' + y0.toFixed(1) + 'A' + r + ' ' + r + ' 0 0 1 ' + x1.toFixed(1) + ' ' + y1.toFixed(1); };

  function uvGauge(v) {
    const max = 14, seg = [[0, 3], [3, 6], [6, 8], [8, 11], [11, 14]];
    const a = Math.min(max, Math.max(0, v || 0)) / max, ang = Math.PI * (1 - a);
    return SVG('0 0 200 112', seg.map((s, i) => '<path d="' + arc(s[0] / max + .006, s[1] / max - .006, 80) + '" stroke="' + UVC[i] + '" stroke-width="18" fill="none"/>').join('') +
      (v == null ? '' : '<line x1="100" y1="100" x2="' + (100 + 66 * Math.cos(ang)).toFixed(1) + '" y2="' + (100 - 66 * Math.sin(ang)).toFixed(1) + '" stroke="#fff" stroke-width="6" stroke-linecap="round"/><circle cx="100" cy="100" r="9" fill="#fff"/>'));
  }
  function windDial(deg, gustLv) {
    const ticks = Array.from({ length: 16 }, (_, i) => '<line x1="50" y1="6" x2="50" y2="' + (i % 4 ? 10 : 14) + '" stroke="rgba(255,255,255,.55)" stroke-width="' + (i % 4 ? 1.5 : 3) + '" transform="rotate(' + (i * 22.5) + ' 50 50)"/>').join('');
    // arrow points the way the wind is blowing (from `deg`, towards deg + 180)
    const arrow = deg == null ? '' : '<g transform="rotate(' + (deg + 180) + ' 50 50)"><path d="M50 18l11 20h-7v26h-8V38h-7z" fill="' + (gustLv != null ? LV[gustLv] : '#fff') + '"/></g>';
    return SVG('0 0 100 100', '<circle cx="50" cy="50" r="44" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.35)" stroke-width="2"/>' + ticks + '<text x="50" y="27" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">N</text>' + arrow);
  }
  function ring(pct, colour) {
    const r = 40, c = 2 * Math.PI * r, f = Math.max(0, Math.min(100, pct || 0)) / 100;
    return SVG('0 0 100 100', '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="12"/><circle cx="50" cy="50" r="' + r + '" fill="none" stroke="' + colour + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + (c * f).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 50 50)"/><path d="M50 30s11 13 11 21a11 11 0 0 1-22 0c0-8 11-21 11-21z" fill="' + colour + '" opacity=".9"/>');
  }
  const AQCOL = ['#3ea72d', '#f2d400', '#f18b00', '#e53210', '#7e0023'];
  function aqBar(rank) {
    return '<div class="wv-aqbar">' + AQCOL.map((c, i) => '<i style="background:' + c + (i === rank ? ';outline:.14em solid #fff;transform:scaleY(1.5)' : ';opacity:' + (rank == null ? .5 : .45)) + '"></i>').join('') + '</div>';
  }

  // --- weather station source (Weather underground personal weather station via the data worker's /pws/current) ---
  // The widget can show a station's readings instead of the forecast, with every safety warning and tip working as usual.
  // "Fill in from the forecast" supplies whatever the station doesn't measure (UV, rain chance, today's highs, air quality, warnings).
  const pwsCache = {};
  function stationOf(w, ctx) {
    let id = String(w.stationId || '').trim().toUpperCase(), key = String(w.apiKey || '').trim();
    if (!id && ctx.station) { const sd = ctx.station() || {}; id = String(sd.id || '').toUpperCase(); key = key || sd.key || ''; }
    return { id, key };
  }
  function stationLoad(w, ctx) {
    const st = stationOf(w, ctx), base = String(ctx.proxy || '').replace(/\/+$/, '');
    if (!st.id) return null;
    const c = pwsCache[st.id + '|' + st.key] || (pwsCache[st.id + '|' + st.key] = { at: 0, busy: false, d: null });
    if (base && !c.busy && Date.now() - c.at > 12e4) {
      c.busy = true; c.at = Date.now();
      fetch(base + '/pws/current?stationId=' + encodeURIComponent(st.id), { headers: st.key ? { 'X-PWS-Key': st.key } : {} })
        .then(r => r.json().catch(() => ({})).then(j => r.ok ? j : { error: j.error || 'HTTP ' + r.status })).catch(e => ({ error: String(e.message || e) }))
        .then(d => { c.d = d; c.busy = false; });
    } else if (!base && !c.d) c.d = { error: 'No data worker set' };
    return c;
  }
  const SAMPLE_STN = { station: { id: 'SAMPLE', name: 'Sample station' }, tempC: 33.5, feelsC: 36.2, humidity: 58, windKmh: 14, gustKmh: 33, windDir: 200, rainRateMmh: 0, rainTodayMm: 1.2, uv: null, solarWm2: 700, observed: null };
  const nn = v => v != null && isFinite(v) ? v : null;
  function stationL(w, s) {
    const fill = w.fill !== false, F = fill ? live : { wx: null, day: null, uv: null, aq: null, warn: [], errors: {} }, bw = F.wx || {}, bd = F.day || {};
    const raining = nn(s.rainRateMmh) != null && s.rainRateMmh > 0, nameOf = (s.station && (s.station.name || s.station.id)) || 'Weather station';
    const or = (a, b) => a != null ? a : b != null ? b : null;
    const code = raining ? (bw.code >= 51 && bw.code <= 99 ? bw.code : 61) : bw.code >= 51 && bw.code <= 94 ? 3 : bw.code != null ? bw.code : 1;
    const wx = {
      temp: or(nn(s.tempC), bw.temp), temp_feels_like: or(nn(s.feelsC), bw.temp_feels_like), humidity: or(nn(s.humidity), bw.humidity), precip: raining ? s.rainRateMmh : (nn(s.rainRateMmh) != null ? 0 : bw.precip),
      wind: nn(s.windKmh) != null ? { speed_kilometre: Math.round(s.windKmh), direction: compass(s.windDir), deg: nn(s.windDir) } : (bw.wind || null),
      gust: nn(s.gustKmh) != null ? { speed_kilometre: Math.round(s.gustKmh) } : (bw.gust || null),
      station: { name: nameOf }, code, uv: or(nn(s.uv), bw.uv), isDay: nn(s.solarWm2) != null ? s.solarWm2 > 5 : bw.isDay !== false
    };
    const day = Object.assign({}, bd, { code: fill && bd.code != null ? bd.code : code, short_text: raining ? 'Raining' : bd.short_text || '' });
    if (!fill) Object.assign(day, { rain: {}, uv: {} });
    const uv = nn(s.uv) != null ? { src: 'station', index: s.uv, site: nameOf, ok: true } : F.uv;
    return { wx, day, uv, aq: F.aq, warn: F.warn || [], errors: F.errors || {}, at: s.observed ? Date.parse(s.observed) : Date.now(), station: nameOf, sid: s.station && s.station.id };
  }
  // the data to draw: the forecast, or the station (falling back to the forecast, if filling in, while the station can't be read)
  function sourceL(w, ctx) {
    if (w.source !== 'Weather station') return { L: live };
    if (w.sample) return { L: stationL(w, SAMPLE_STN) };
    const c = stationLoad(w, ctx), st = stationOf(w, ctx);
    if (!st.id) return { msg: 'Enter the weather station ID in the widget settings' };
    if (!c || !c.d) return { msg: 'Reading the weather station…' };
    if (c.d.error) return w.fill !== false && live.wx ? { L: live, note: 'Station unavailable (' + c.d.error + '): showing the forecast' } : { msg: 'Weather station unavailable: ' + c.d.error };
    return { L: stationL(w, c.d) };
  }

  function visualHTML(w, ctx) {
    const esc = ctx.esc, safetyRules = ctx.addonSettings('weather').safety;
    const so = sourceL(w, ctx);
    if (so.msg) return '<div class="wv wv-empty" style="background:' + sky(1, true) + '"><b>' + esc(so.msg.split(':')[0]) + '</b><span>' + esc(so.msg.indexOf(':') > 0 ? so.msg.slice(so.msg.indexOf(':') + 1).trim() : '') + '</span></div>';
    const L = so.L, x = L.wx, d = L.day || {}, s = safety(L, safetyRules);
    if (!x) return '<div class="wv wv-empty" style="background:' + sky(1, true) + '"><b>Weather unavailable</b><span>' + esc((L.errors && L.errors.wx) || 'Loading weather…') + '</span></div>';
    const day = x.isDay !== false, code = x.code;
    const cards = [];
    const card = (title, graphic, big, small, lv) => cards.push('<div class="wv-c"' + (lv ? ' style="--lv:' + LV[lv] + '"' : '') + '><span class="wv-k">' + title + '</span><div class="wv-gfx">' + graphic + '</div><b>' + big + '</b><span class="wv-s">' + small + '</span></div>');
    if (w.tUV) {
      const u = L.uv && L.uv.index != null ? L.uv.index : null;
      card('UV index', uvGauge(u), u != null ? Math.round(u) + '<i class="wv-dot" style="background:' + uvColour(u) + '"></i>' : '–', (s.uv ? esc(s.uv.name) : u != null ? uvCat(u) : '') + (d.uv && d.uv.max_index != null ? ' · max ' + d.uv.max_index : ''), s.uv && s.uv.sev ? +s.uv.sev : null);
    }
    if (w.tWind) {
      const g = x.gust && x.gust.speed_kilometre, glv = g >= 75 ? 3 : g >= 45 ? 2 : g >= 30 ? 1 : null;
      card('Wind', windDial(x.wind && x.wind.deg, glv), (x.wind && x.wind.speed_kilometre != null ? x.wind.speed_kilometre : '–') + '<small> km/h</small>', (x.wind && x.wind.direction ? 'From ' + x.wind.direction : '') + (g ? ' · gusts ' + g : ''), glv);
    }
    if (w.tHum) card('Humidity', ring(x.humidity, '#7cc4ff'), (x.humidity != null ? x.humidity : '–') + '<small>%</small>', x.precip ? x.precip + ' mm rain now' : d.rain && d.rain.chance != null ? d.rain.chance + '% chance of rain' : 'Relative humidity');
    if (w.tAQ) {
      const a = L.aq, lvl = a && a.cat ? [0, 0, 1, 2, 3, 3][a.rank] : null;
      card('Air quality', aqBar(a && a.cat ? Math.min(4, a.rank) : null), a && a.cat ? esc(a.cat) : '–', a && a.cat ? 'Main: ' + esc(a.by === 'OZONE' ? 'Ozone' : a.by || '–') + (a.src === 'modelled' ? ' · modelled' : '') : 'Unavailable', lvl || null);
    }
    const tips = w.tips && s.tips.length ? '<ul class="wv-tips">' + s.tips.slice(0, 8).map(([k, t, c]) => '<li class="' + (c || k) + '">' + glyph((c || k) === 'cold' ? 'cold' : k === 'sun' ? 'sun' : 'drop') + esc(t) + '</li>').join('') + '</ul>' : '';
    const nb = t => esc(t).replace(/(\d) (km\/h|m\/s|mm|ml|°|%|minutes|min|hours)/g, '$1\u00a0$2').replace(/A-frames/g, 'A\u2011frames');
    const acts = w.actions ? '<ol class="wv-a">' + s.items.slice(0, tips ? 3 : 4).map(i => '<li style="--lv:' + LV[i.lv] + '"><i>' + glyph(AI[i.icon]) + '</i><span>' + nb(i.text) + '</span></li>').join('') + '</ol>' : '';
    const upd = L.at ? new Date(L.at) : null;
    const stn = L !== live, src = (stn ? 'Weather: ' + esc(L.station || 'station') + (L.sid ? ' (' + esc(L.sid) + ')' : '') + (w.fill !== false ? ' · gaps filled by Open-Meteo.com (CC BY 4.0)' : '') : 'Weather: Open-Meteo.com (CC BY 4.0)') + (so.note ? ' · ' + esc(so.note) : '') + (L.uv ? (L.uv.src === 'station' ? ' · UV: station sensor' : L.uv.src === 'measured' ? ' · UV: ARPANSA ' + esc(L.uv.site) + ' (measured, indicative only)' : ' · UV: Open-Meteo forecast') : '') + (L.aq ? (L.aq.src === 'measured' ? ' · Air: NSW ' + esc(L.aq.site) + ' (measured)' : ' · Air: CAMS via Open-Meteo (modelled)') : '') + (upd ? ' · updated ' + ctx.fmtTime(upd) : '');
    const place = w.title || (L !== live && L.station) || ctx.venue.city || (ctx.venue.place || '').split(',')[0] || '';
    // a few "today" facts to fill the left column
    const today = [];
    const fact = (g, t) => today.push('<li>' + glyph(g) + '<span>' + t + '</span></li>');
    if (d.uv && d.uv.start_time) fact('sun', 'Sun protection ' + tm(d.uv.start_time) + '–' + tm(d.uv.end_time));
    else if (d.uv && d.uv.max_index != null) fact('sun', 'UV stays low today');
    if (d.rain && d.rain.chance != null) fact('rain', d.rain.chance + '% chance of rain');
    if (x.gust && x.gust.speed_kilometre) fact('wind', 'Gusts to ' + x.gust.speed_kilometre + ' km/h');
    return '<div class="wv" style="background:' + (w.bgMode === 'None' || (!w.bgMode && w.skyBg === false) ? 'transparent' : w.bgMode === 'Temperature gradient' ? (ctx.wxGradient ? ctx.wxGradient('temp', x.temp) : null) || sky(code, day) : sky(code, day)) + '">' +
      '<div class="wv-hero"><span class="wv-k">' + esc(place) + '</span>' +
        '<div class="wv-now"><div class="wv-icon">' + icon(code, day) + '</div><div class="wv-temp">' + (x.temp != null ? Math.round(x.temp) : '–') + '<sup>°</sup></div></div>' +
        '<div class="wv-cond">' + esc(d.short_text || '') + '</div>' +
        '<div class="wv-sub">Feels like ' + (x.temp_feels_like != null ? Math.round(x.temp_feels_like) + '°' : '–') + (s.temp ? ' · ' + esc(s.temp.name) : '') + '</div>' +
        '<div class="wv-hl">' + (d.temp_max != null ? '<span>↑ ' + d.temp_max + '°</span>' : '') + (d.temp_min != null ? '<span>↓ ' + d.temp_min + '°</span>' : '') + '</div>' +
        '<ul class="wv-today">' + today.join('') + '</ul>' +
        '<div class="wv-status" style="--lv:' + LV[s.level] + '">' + glyph(s.level ? 'warn' : 'ok') + s.label + '</div>' +
      '</div>' +
      '<div class="wv-main"><div class="wv-cards n' + cards.length + '">' + cards.join('') + '</div>' + tips + acts + '</div>' +
      '<div class="wv-f">' + src + '</div></div>';
  }

  const VCSS = `
.w-weather, .w-cwStation { container-type: size; }
.w-weather .wxw, .w-cwStation .wxw { display: flex; overflow: hidden; border-radius: calc(var(--k) * 24px); }
.wv { flex: 1; display: grid; grid-template-columns: minmax(0, 32%) minmax(0, 1fr); grid-template-rows: minmax(min-content, 1fr) auto; gap: .6em 1.2em; padding: 1em 1.2em .6em; color: #fff; position: relative; }
.wv::after { content: ''; position: absolute; inset: 0; background: radial-gradient(120% 80% at 0% 0%, rgba(255,255,255,.14), transparent 60%); pointer-events: none; }
.wv > * { position: relative; z-index: 1; }
.wv-empty { display: grid; place-content: center; text-align: center; gap: .4em; font-size: 1.3em; }
.wv-k { font-size: .62em; font-weight: 700; letter-spacing: .02em; opacity: .8; }
.wv-hero { display: flex; flex-direction: column; gap: .25em; min-width: 0; }
.wv-now { display: flex; align-items: center; gap: .2em; margin-top: .1em; }
.wv-icon { width: 4.6em; flex: none; filter: drop-shadow(0 .15em .3em rgba(0,0,0,.25)); }
.wv-icon svg { display: block; width: 100%; height: auto; }
.wv-gfx svg { display: block; }
.wv-temp { font-size: 5.6em; font-weight: 800; line-height: .9; letter-spacing: -.04em; font-variant-numeric: tabular-nums; }
.wv-temp sup { font-size: .45em; vertical-align: .9em; margin-left: .02em; }
.wv-cond { font-size: 1.6em; font-weight: 800; line-height: 1.05; }
.wv-sub { font-size: .9em; opacity: .9; }
.wv-hl { display: flex; gap: .8em; font-size: 1em; font-weight: 700; }
.wv-hl span:last-child { opacity: .75; }
.wv-today { list-style: none; margin: .5em 0 0; padding: .55em 0 0; border-top: .05em solid rgba(255,255,255,.3); display: grid; gap: .35em; font-size: .82em; }
.wv-today li { display: flex; align-items: center; gap: .5em; }
.wv-today svg { width: 1.1em; height: 1.1em; flex: none; opacity: .9; }
.wv-status { margin-top: auto; align-self: flex-start; display: inline-flex; align-items: center; gap: .35em; background: var(--lv); color: #111; font-weight: 800; font-size: 1.15em; padding: .3em .8em .3em .55em; border-radius: 99em; box-shadow: 0 .2em .6em rgba(0,0,0,.25); }
.wv-status svg { width: 1em; height: 1em; }
.wv-main { display: flex; flex-direction: column; gap: .55em; min-width: 0; }
.wv-cards { display: grid; gap: .5em; grid-template-columns: repeat(var(--n, 4), minmax(0, 1fr)); }
.wv-cards.n3 { --n: 3; } .wv-cards.n2 { --n: 2; } .wv-cards.n1 { --n: 1; }
.wv-c { display: flex; flex-direction: column; align-items: center; text-align: center; gap: .1em; padding: .5em .5em .55em; border-radius: .55em; background: rgba(255,255,255,.12); border: .06em solid rgba(255,255,255,.18); box-shadow: inset 0 .18em 0 var(--lv, transparent); }
.wv-c .wv-k { align-self: flex-start; }
.wv-gfx { height: 3.3em; width: 100%; display: grid; place-items: center; margin: .15em 0 .2em; }
.wv-gfx svg { height: 100%; width: auto; max-width: 100%; }
.wv-c b { font-size: 1.7em; line-height: 1; font-variant-numeric: tabular-nums; display: inline-flex; align-items: baseline; gap: .12em; margin-top: auto; }
.wv-dot { width: .32em; height: .32em; border-radius: 50%; align-self: center; box-shadow: 0 0 0 .05em rgba(255,255,255,.7); }
.wv-c b small { font-size: .45em; font-weight: 700; }
.wv-s { font-size: .62em; opacity: .88; }
.wv-aqbar { display: flex; gap: .14em; width: 92%; align-items: center; }
.wv-aqbar i { flex: 1; height: .55em; border-radius: .25em; }
.wv-tips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: .3em; }
.wv-tips li { display: inline-flex; align-items: center; gap: .3em; font-weight: 800; font-size: .78em; padding: .28em .75em .28em .5em; border-radius: 99em; color: #121212; background: #ffb37a; }
.wv-tips li.sun { background: #ffe066; } .wv-tips li.cold { background: #a9d6ff; }
.wv-tips svg { width: 1em; height: 1em; }
.wv-a { list-style: none; margin: 0; padding: 0; display: grid; gap: .35em; }
.wv-a li { display: grid; grid-template-columns: 1.5em 1fr; gap: .5em; align-items: center; padding: .4em .7em .4em .5em; border-radius: .45em; background: rgba(0,0,0,.28); border-left: .3em solid var(--lv); font-size: .82em; line-height: 1.22; }
.wv-a i { display: grid; place-items: center; width: 1.5em; height: 1.5em; border-radius: 50%; background: var(--lv); color: #111; }
.wv-a i svg { width: .9em; height: .9em; }
.wv-f { grid-column: 1 / -1; font-size: .48em; opacity: .72; }
/* tall screens: stack everything */
@container (max-aspect-ratio: 1/1) {
  .wv { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto; align-content: start; gap: .8em; }
  .wv-hero { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 1em; align-items: start; }
  .wv-hero > .wv-k, .wv-hero > .wv-now, .wv-hero > .wv-cond, .wv-hero > .wv-sub, .wv-hero > .wv-hl { grid-column: 1; }
  .wv-today { grid-column: 2; grid-row: 2 / span 4; margin: 0; padding: 0 0 0 1em; border-top: 0; border-left: .05em solid rgba(255,255,255,.3); align-self: center; }
  .wv-status { grid-column: 1 / -1; margin-top: .4em; }
  .wv-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .wv-cards.n1 { grid-template-columns: 1fr; }
}
`;

  const widgetsDef = { weather: {
        label: 'Weather & safety', uses: ['weather'],
        defaults: { w: 46, h: 22, size: 34, source: 'Forecast', stationId: '', apiKey: '', fill: true, title: '', bgMode: 'Weather sky', tHum: true, tWind: true, tUV: true, tAQ: true, actions: true, tips: true, color: '' },
        fields: [['source', 'Weather from', 'sel', ['Forecast', 'Weather station']], ['stationId', 'Weather station ID (blank = the one already set up on another widget or page rule here)', 'text', null, w => w.source === 'Weather station'], ['apiKey', 'Station API key (blank = use the data worker\'s key). Stored in this setup, so anyone who can open the screen maker or a backup can see it', 'password', null, w => w.source === 'Weather station'], ['fill', 'Fill in what the station doesn\'t measure (UV, rain chance, highs and lows, air quality, warnings) from the forecast', 'chk', null, w => w.source === 'Weather station'], ['title', 'Heading (blank = place or station name)', 'text'], ['bgMode', 'Background', 'sel', ['Weather sky', 'Temperature gradient', 'None']], ['size', 'Text size (px)', 'num'], ['tHum', 'Humidity', 'chk'], ['tWind', 'Wind', 'chk'], ['tUV', 'UV', 'chk'], ['tAQ', 'Air quality', 'chk'], ['actions', 'Safety actions', 'chk'], ['tips', 'Temperature & sun tips', 'chk'], ['color', 'Colour', 'color']],
        // station readings load in the background: repaint the widget when they change
        tick(el, w, ctx) { if (w.source !== 'Weather station') return; const h = visualHTML(w, ctx); if (el._h !== h) { el.innerHTML = h; el._h = h; } },
        render: (w, ctx, p) => '<div class="wxw" data-grow="2.2" data-fs="' + (+w.size || 30) + '" style="font-size:calc(var(--k) * ' + (+w.size || 30) + 'px);color:' + ctx.esc(w.color || p.ink) + ';--acc:' + ctx.esc(p.accent) + '">' + visualHTML(w, ctx) + '</div>'
      } };
  VenueScroller.addon({
    id: 'weather',
    name: 'Weather & safety',
    version: '1.0.0',
    // publishes ctx.data('weather') every 10 minutes for any widget to use
    data: {
      id: 'weather', every: 600, always: true, cache: false, // always: page weather rules and {temp} read it too; keeps its own cache (vs-live)
      async fetch(ctx) {
        const st = ctx.addonSettings('weather');
        configure({ lat: ctx.venue.lat, lon: ctx.venue.lon, geohash: ctx.venue.geohash, proxy: ctx.venue.proxy || ctx.sharedProxy, key: st.openMeteoKey });
        // another tab (or an earlier load) fetched this a moment ago: reuse it
        try {
          const s = JSON.parse(localStorage.getItem('vs-live')), want = cfg.lat + ',' + cfg.lon + ',' + (cfg.key ? 'k' : '') + (cfg.proxy || '');
          if (s && s.at && s.pos === want && Date.now() - s.at < 540000) { Object.assign(live, s); return live; }
        } catch (e) {}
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
      for (const l of st.safety.temp.concat(st.safety.uv)) {
        if (OLD_TEXT[l.action]) l.action = OLD_TEXT[l.action];
        if (OLD_TEXT[l.tips]) l.tips = OLD_TEXT[l.tips];
        if (l.tips === OLD_UV_TIPS) { const d = DEFAULT_SAFETY.uv.find(x => x.at === +l.at); if (d) l.tips = d.tips; }
      }
      c.pages.forEach(p => p.widgets.forEach(x => { delete x.heatTips; delete x.uvTips; if (x.type === 'weather') { delete x.look; delete x.tTemp; } }));
    },
    widgets: { weather: widgetsDef.weather },
    css: VCSS,
    templates: { weather: { name: 'Weather & safety', make: W => [W('weather', 0, 0, 48, 27, { size: 36 })] } }
  });

  const stationW = w => Object.assign({}, w, { source: 'Weather station' });
  window.LiveData = { test, searchPlace, get: () => live, safety, DEFAULT_SAFETY,
    // the same page as the Weather & safety widget, fed by a weather station (used by add-ons such as the CW weather station)
    stationRender: (w, ctx, p) => widgetsDef.weather.render(stationW(w), ctx, p), stationTick: (el, w, ctx) => widgetsDef.weather.tick(el, stationW(w), ctx) };
})();
