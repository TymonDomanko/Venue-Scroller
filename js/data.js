/* Live data: BoM weather, ARPANSA UV, NSW air quality, plus safety advice.
   All three sources are fetched from the browser. If a source blocks
   cross-site requests, set a Data proxy URL (see proxy/ in the repo). */
(function () {
  'use strict';

  const SRC = {
    bom: p => 'https://api.weather.bom.gov.au/v1/' + p,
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

  let cfg = { proxy: '', geohash: '' };
  const live = { wx: null, day: null, warn: [], uv: null, aq: null, at: 0, errors: {} };
  const subs = new Set();
  let timer = null;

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

  // --- BoM ---
  async function searchBom(q) {
    const j = await getJSON('bom', 'locations?search=' + encodeURIComponent(q));
    return (j.data || []).map(d => ({ geohash: d.geohash, name: d.name, state: d.state, postcode: d.postcode }));
  }
  async function loadBom(gh) {
    const g6 = gh.slice(0, 6);
    const [o, f, w] = await Promise.allSettled([
      getJSON('bom', 'locations/' + g6 + '/observations'),
      getJSON('bom', 'locations/' + gh + '/forecasts/daily'),
      getJSON('bom', 'locations/' + gh + '/warnings')
    ]);
    if (o.status === 'fulfilled') { live.wx = o.value.data || null; delete live.errors.bom; }
    else live.errors.bom = String(o.reason && o.reason.message || o.reason);
    if (f.status === 'fulfilled') live.day = (f.value.data || [])[0] || null;
    if (w.status === 'fulfilled') live.warn = (w.value.data || []).filter(x => !x.phase || !/cancel/i.test(x.phase));
  }

  // --- ARPANSA UV ---
  async function loadUV(pos) {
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
      live.uv = { index: isNaN(v) ? null : v, site: site[0], time: (el.querySelector('time') || {}).textContent || '', ok: /ok/i.test(st) };
      delete live.errors.uv;
    } catch (e) { live.errors.uv = String(e.message || e); }
  }

  // --- NSW air quality ---
  let aqSites = null;
  const fmtD = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  async function loadAQ(pos) {
    if (!pos) return;
    try {
      if (!aqSites) aqSites = await getJSON('aq', 'get_SiteDetails');
      // the published guide has lat/lon swapped in places, so accept either
      const pts = aqSites.map(s => {
        let la = +s.Latitude, lo = +s.Longitude;
        if (la > 0 && lo < 0) [la, lo] = [lo, la];
        return { id: s.Site_Id, name: s.SiteName, d: dist(pos.lat, pos.lon, la, lo) };
      }).filter(s => isFinite(s.d)).sort((a, b) => a.d - b.d);
      const site = pts[0];
      if (!site || site.d > 60) { live.aq = { none: true }; return; }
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
      live.aq = { site: site.name, cat: worst, by, values: latest, rank: rank(worst) };
      delete live.errors.aq;
    } catch (e) { live.errors.aq = String(e.message || e); }
  }

  async function refresh() {
    if (!cfg.geohash) { live.errors.bom = 'No weather location set'; emit(); return; }
    const pos = geoDecode(cfg.geohash);
    await Promise.all([loadBom(cfg.geohash), loadUV(pos), loadAQ(pos)]);
    live.at = Date.now();
    try { localStorage.setItem('vs-live', JSON.stringify(live)); } catch (e) {}
    emit();
  }
  function emit() { subs.forEach(f => { try { f(live); } catch (e) { console.error(e); } }); }

  function configure(c) {
    const changed = c.geohash !== cfg.geohash || c.proxy !== cfg.proxy;
    cfg = { proxy: c.proxy || '', geohash: c.geohash || '' };
    if (!changed && timer) return;
    clearInterval(timer);
    timer = setInterval(refresh, 10 * 60 * 1000);
    refresh();
  }

  async function test() {
    const out = [];
    const t = async (name, f) => { try { await f(); out.push([name, true, 'OK']); } catch (e) { out.push([name, false, String(e.message || e)]); } };
    await t('BoM', () => getJSON('bom', 'locations?search=Sydney'));
    await t('ARPANSA UV', async () => { const r = await fetch(url('uv')); if (!r.ok) throw new Error('HTTP ' + r.status); });
    await t('NSW air quality', () => getJSON('aq', 'get_SiteDetails'));
    return out;
  }

  // restore last good data so a screen isn't blank after a reload
  try { Object.assign(live, JSON.parse(localStorage.getItem('vs-live')) || {}); } catch (e) {}

  // ---------- Safety advice ----------
  const uvCat = i => i == null ? '' : i < 3 ? 'Low' : i < 6 ? 'Moderate' : i < 8 ? 'High' : i < 11 ? 'Very high' : 'Extreme';
  const tm = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(':00', ''); };

  function safety(L) {
    const a = [];
    const add = (lv, icon, text) => a.push({ lv, icon, text });
    const w = L.wx || {}, d = L.day || {};
    const temp = w.temp, feels = w.temp_feels_like != null ? w.temp_feels_like : w.temp;
    const rh = w.humidity;
    const gust = Math.max(w.gust && w.gust.speed_kilometre || 0, w.wind && w.wind.speed_kilometre || 0);
    const uvNow = L.uv && L.uv.index, uvMax = d.uv && d.uv.max_index;

    for (const x of (L.warn || [])) {
      const t = x.short_title || x.title || 'Weather warning';
      add(/severe|thunder|fire|flood|cyclone|extreme|heat/i.test(t) ? 3 : 2, '⚠', t + ' — follow BoM and emergency service advice.');
    }
    if (feels != null) {
      if (feels >= 40) add(3, '🌡', 'Extreme heat: reschedule heavy work, rest in cool shade often, and call 000 for confusion, collapse or hot dry skin.');
      else if (feels >= 35) add(2, '🌡', 'Hot: drink water every 15–20 minutes, take shade breaks and watch each other for dizziness or cramps.');
      else if (feels >= 30) add(1, '🌡', 'Warm: keep water handy and take breaks in the shade.');
      else if (feels <= 5) add(1, '🧥', 'Cold: dress in layers and take warm breaks.');
    }
    if (rh != null && temp != null) {
      if (rh >= 70 && temp >= 26) add(1, '💧', 'Humid: sweat cools you less, so slow the pace and rest more often.');
      if (rh <= 20 && temp >= 30) add(1, '🔥', 'Very dry: higher fire risk, so no sparks or open flames outdoors.');
    }
    if (gust >= 75) add(3, '💨', 'Damaging gusts: keep people clear of marquees and temporary structures, and stop all work at height.');
    else if (gust >= 45) add(2, '💨', 'Strong gusts: stop elevating-work-platform use (many are rated to 45 km/h), lower banners and flags, secure A-frames and umbrellas.');
    else if (gust >= 30) add(1, '💨', 'Breezy: secure loose signs, umbrellas, bins and banners.');
    const uvRef = Math.max(uvNow || 0, 0);
    if (uvRef >= 11) add(3, '☀', 'Extreme UV: avoid the sun in the middle of the day. Slip, slop, slap, seek and slide.');
    else if (uvRef >= 8) add(2, '☀', 'Very high UV: SPF50+ sunscreen every 2 hours, broad-brim hat, shirt, sunnies and shade.');
    else if (uvRef >= 3) add(1, '☀', 'UV ' + uvCat(uvRef).toLowerCase() + ': hat, sunscreen and sunnies outdoors.');
    else if (uvMax >= 3 && d.uv.start_time) add(1, '☀', 'Sun protection needed ' + tm(d.uv.start_time) + '–' + tm(d.uv.end_time) + ' (UV peaks at ' + uvMax + ').');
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
    return { level, label: ['All good', 'Take care', 'Caution', 'Danger'][level], items: a };
  }

  window.LiveData = { configure, refresh, test, searchBom, subscribe: f => subs.add(f), get: () => live, safety, uvCat, geoDecode, tm };
})();
