/* Built-in add-on: Sydney Trains departures.
   Live departures for a station from Transport for NSW's Trip Planner API (open data, CC BY 4.0).
   The API doesn't allow browser requests and its key must stay private, so requests go through
   the data worker (/tfnsw/...), which adds the key. The site owner sets the key on the worker:
     npx wrangler secret put TFNSW_API_KEY
   The board only fetches while it's on screen, at most once a minute per station. */
(function () {
  'use strict';
  const VS = window.VenueScroller;

  // Sydney Trains line colours (approximate), plus Metro
  const LINE = { T1: '#F99D1C', T2: '#0098CD', T3: '#F37021', T4: '#005AA3', T5: '#C4258F', T6: '#7D3F21', T7: '#6F818E', T8: '#00954C', T9: '#D11F2F',
    BMT: '#F99D1C', CCN: '#D11F2F', SCO: '#005AA3', SHL: '#00954C', HUN: '#833134', M1: '#168388', M: '#168388' };
  const lineColour = l => LINE[l] || LINE[String(l).replace(/\d+$/, '')] || '#555b66';

  // ---- data, shared by every board on the page ----
  const cache = {};          // stopId -> { at, data, err, loading }
  const ids = {};            // station text -> { id, name }
  const base = ctx => (ctx.proxy || '').replace(/\/+$/, '');
  async function tf(ctx, path) {
    if (!base(ctx)) throw new Error('Train times need a data worker with a Transport for NSW key.');
    const r = await fetch(base(ctx) + '/tfnsw/' + path);
    if (!r.ok) { let m = 'HTTP ' + r.status; try { m = (await r.json()).error || m; } catch (e) {} throw new Error(m); }
    return r.json();
  }
  async function findStations(ctx, q) {
    const j = await tf(ctx, 'stop_finder?outputFormat=rapidJSON&type_sf=stop&coordOutputFormat=EPSG%3A4326&TfNSWSF=true&version=10.2.1.42&name_sf=' + encodeURIComponent(q));
    return (j.locations || []).filter(l => l.type === 'stop' || l.type === 'platform')
      .map(l => ({ id: l.id, name: l.disassembledName || l.name, full: l.name, coord: Array.isArray(l.coord) ? l.coord : null, trains: (l.productClasses || []).some(c => c === 1 || c === 2), best: !!l.isBest, quality: l.matchQuality || 0 }))
      .sort((a, b) => (b.trains - a.trains) || (b.best - a.best) || (b.quality - a.quality));
  }
  async function resolve(ctx, station) {
    const s = String(station || '').trim();
    if (!s) throw new Error('Set a station in the board settings.');
    if (/^\d{5,}$/.test(s)) return (ids[s] = ids[s] || { id: s, name: '', coord: null });
    if (ids[s]) return ids[s];
    const list = await findStations(ctx, s);
    const hit = list.find(x => x.trains) || list[0];
    if (!hit) throw new Error('No station found for “' + s + '”.');
    return (ids[s] = { id: hit.id, name: hit.name, coord: hit.coord });
  }
  const LIMIT = 150; // departures asked for (TfNSW's default is 40, about an hour at a busy station)
  const EXCL = metro => '&excludedMeans=checkbox' + [4, 5, 7, 9, 11].concat(metro ? [] : [2]).map(m => '&exclMOT_' + m + '=1').join('');
  async function load(ctx, w) {
    const st = await resolve(ctx, w.station);
    const key = st.id + (w.metro ? ':m' : '');
    const c = cache[key] = cache[key] || {};
    if (c.loading || (c.at && Date.now() - c.at < Math.max(45, +w.refresh || 60) * 1000)) return { key, st };
    c.loading = true;
    try {
      const j = await tf(ctx, 'departure_mon?outputFormat=rapidJSON&coordOutputFormat=EPSG%3A4326&mode=direct&type_dm=stop&name_dm=' + encodeURIComponent(st.id) +
        '&departureMonitorMacro=true&TfNSWDM=true&version=10.2.1.42&limit=' + LIMIT + EXCL(w.metro));
      c.data = (j.stopEvents || []).map(e => {
        const t = e.transportation || {}, loc = e.location || {};
        const plat = (/Platform\s*(\w+)/i.exec(loc.disassembledName || loc.name || '') || [])[1] || (loc.properties && loc.properties.platformName) || '';
        const rid = t.id || '', dest = ((t.destination && t.destination.name) || '').replace(/ Station$/, '');
        return {
          // exact route = TfNSW route variant (line, pattern, direction) + destination
          route: (rid || t.number || '') + '|' + ((t.destination && t.destination.id) || dest),
          dir: rid.split(':')[3] || '',
          line: t.disassembledName || (t.number || '').split(' ')[0] || '',
          lineName: t.number || '',
          dest: ((t.destination && t.destination.name) || '').replace(/ Station$/, ''),
          plat, planned: e.departureTimePlanned, est: e.departureTimeEstimated || null,
          live: !!e.isRealtimeControlled, cancelled: !!(e.properties && /cancel/i.test(e.properties.RealtimeTripStatus || ''))
        };
      }).filter(d => d.planned);
      const l0 = j.locations && j.locations[0];
      if (l0 && !st.name) st.name = l0.disassembledName || l0.name;
      if (l0 && !st.coord && Array.isArray(l0.coord)) st.coord = l0.coord;
      c.at = Date.now(); c.err = null;
    } catch (e) { c.err = e.message || String(e); c.at = Date.now() - 30000; }
    finally { c.loading = false; }
    return { key, st };
  }

  // ---- travel time to the station ----
  // set minutes, or estimate the walk from the venue's location: straight-line distance × 1.3 for streets, at 4.8 km/h
  function travel(w, ctx) {
    const set = +w.travel;
    if (set > 0) return { min: Math.round(set), how: 'set' };
    if (!w.autoWalk) return null;
    const st = ids[String(w.station || '').trim()], v = ctx.venue;
    if (!st || !st.coord || v.lat == null || v.lat === '' || v.lon == null) return null;
    const [la, lo] = st.coord, R = 6371, t = Math.PI / 180;
    const a = Math.sin((la - v.lat) * t / 2) ** 2 + Math.cos(v.lat * t) * Math.cos(la * t) * Math.sin((lo - v.lon) * t / 2) ** 2;
    const km = 2 * R * Math.asin(Math.sqrt(a)) * 1.3;
    return { min: Math.max(1, Math.round(km / 4.8 * 60)), how: 'walk', km };
  }

  // ---- drawing ----
  const mins = d => Math.round((Date.parse(d.est || d.planned) - Date.now()) / 60000);
  const late = d => d.est ? Math.round((Date.parse(d.est) - Date.parse(d.planned)) / 60000) : 0;
  const at = d => Date.parse(d.est || d.planned);

  // pick and order the rows; every row gets the next train on its exact route as "then"
  function pickRows(w, ctx, list) {
    const tt = travel(w, ctx), need = tt ? tt.min : 0;
    const lines = String(w.lines || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
    const plats = String(w.platforms || '').split(/[\s,]+/).filter(Boolean);
    const ahead = +w.ahead > 0 ? +w.ahead : Infinity;
    let up = list.filter(d => mins(d) >= 0 && mins(d) <= ahead && (!lines.length || lines.includes(d.line.toUpperCase())) && (!plats.length || plats.includes(String(d.plat))))
      .sort((a, b) => at(a) - at(b));
    const catchable = d => !need || mins(d) >= need;
    if (need && w.hideMissed !== false) up = up.filter(catchable);
    const follow = w.following !== false;
    const mode = w.group || 'Every train';
    let rows = [];
    if (mode === 'Every train') {
      // every train appears once: as its own row, or as the "then" of the train before it on the same route
      const used = new Set();
      for (const d of up) {
        if (used.has(d)) continue;
        used.add(d);
        const n = follow ? up.find(x => !used.has(x) && x.route === d.route && at(x) > at(d)) : null;
        if (n) used.add(n);
        rows.push(Object.assign({}, d, { next: n || null }));
      }
    } else {
      const keyOf = d => mode === 'Line and direction' ? d.line + '|' + (d.dir || d.dest) : d.route;
      const seen = new Set();
      rows = up.filter(d => { const k = keyOf(d); if (seen.has(k)) return false; seen.add(k); return true; })
        .map(d => Object.assign({}, d, { next: follow ? up.find(x => x !== d && x.route === d.route && at(x) > at(d)) || null : null }));
    }
    return { rows: rows.slice(0, 80), need, catchable };
  }
  const whenHTML = d => d.cancelled ? '<b class="tr-can">Cancelled</b>' : mins(d) <= 0 ? '<b>Now</b>' : '<b>' + mins(d) + '<small> min</small></b>';
  const thenHTML = d => d.next ? '<span class="tr-then">then ' + (mins(d.next) <= 0 ? 'now' : mins(d.next) + ' min') + '</span>' : '';
  const leaveHTML = (d, need, ok) => !need || d.cancelled ? '' : ok ? (mins(d) - need <= 0 ? '<em class="tr-go">Leave now</em> · ' : '<em class="tr-lv">Leave in ' + (mins(d) - need) + ' min</em> · ') : '<em class="tr-miss">Too late to catch</em> · ';
  function rowHTML(d, i, ctx, need, ok, first) {
    const esc = ctx.esc, lt = late(d);
    return '<li class="' + (first ? 'tr-first' : '') + (d.cancelled || !ok ? ' tr-x' : '') + '" data-i="' + i + '">' +
      '<span class="tr-line" style="background:' + lineColour(d.line) + '">' + esc(d.line) + '</span>' +
      '<span class="tr-dest"><b>' + esc(d.dest) + '</b><small><span class="tr-lvx">' + leaveHTML(d, need, ok) + '</span>' + esc(ctx.fmtTime(new Date(d.planned))) +
        (lt >= 1 ? ' · <em>' + lt + ' min late</em>' : '') + (d.live ? '' : ' · timetabled') + (first && d.lineName && !need ? ' · ' + esc(d.lineName.replace(/^\S+\s*/, '')) : '') + '</small></span>' +
      '<span class="tr-plat">' + (d.plat ? '<small>Platform</small><b>' + esc(d.plat) + '</b>' : '') + '</span>' +
      '<span class="tr-when">' + whenHTML(d) + thenHTML(d) + '</span></li>';
  }
  function boardHTML(w, ctx, pin, rest, name, note) {
    const esc = ctx.esc, tt = travel(w, ctx);
    const tnote = tt ? '<span class="tr-walk">' + (tt.how === 'walk' ? 'About ' + tt.min + ' min walk to the station' : tt.min + ' min to the station') + '</span>' : '';
    return '<div class="tr-head"><span class="tr-t">' + glyph + '</span><div><span class="tr-k">' + esc(w.title || 'Trains from') + '</span><b>' + esc(name || w.station || 'Station') + '</b>' + tnote + '</div>' +
      '<span class="tr-clock" data-clock>' + esc(ctx.fmtTime(new Date())) + '</span></div>' +
      '<div class="tr-view"><ol class="tr-list tr-scroll">' + pin + rest + '</ol></div>' +
      '<div class="tr-f">' + (note ? esc(note) + ' · ' : '') + 'Data: Transport for NSW (CC BY 4.0)</div>';
  }
  const glyph = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="14" height="15" rx="3" fill="currentColor"/><rect x="7.5" y="5" width="9" height="5" rx="1" fill="#0b1a33"/><circle cx="8.5" cy="13.5" r="1.3" fill="#0b1a33"/><circle cx="15.5" cy="13.5" r="1.3" fill="#0b1a33"/><path d="M8 17l-3 5M16 17l3 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const message = (w, ctx, text, name) => boardHTML(w, ctx, '', '<li class="tr-none">' + ctx.esc(text) + '</li>', name);

  // size the text so "Rows on screen" rows fit the box
  function sizeBoard(el, w) {
    const stage = el.closest('.stage');
    const k = stage ? parseFloat(getComputedStyle(stage).getPropertyValue('--k')) || 1 : 1;
    const base = (+w.size || 34) * k;
    el.style.fontSize = base + 'px';
    const view = el.querySelector('.tr-view'), list = el.querySelector('.tr-scroll');
    const items = list ? [...list.children].filter(li => !li.dataset.clone) : [];
    const want = Math.max(1, Math.min(items.length, +w.rows || 7));
    if (!view || !items.length) return;
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    const rowH = (items[1] || items[0]).offsetHeight + gap;
    const extra = items[1] ? items[0].offsetHeight - items[1].offsetHeight : 0;
    const needView = want * rowH - gap + extra;
    let f = Math.max(0.5, Math.min(2.4, (view.clientHeight + 1) / needView));
    el.style.fontSize = base * f + 'px';
    // keep the heading on one line
    const head = el.querySelector('.tr-head');
    while (f > 0.5 && head && head.scrollWidth > head.clientWidth + 1) { f -= 0.05; el.style.fontSize = base * f + 'px'; }
  }

  // scroll the list upwards at a constant speed and loop seamlessly, with a one-row gap after the last train
  function stopScroll(el) {
    clearTimeout(el._cycT);
    if (el._anim) { el._progress = el._anim.effect && el._anim.currentTime != null ? (el._anim.currentTime % el._dur) / el._dur : 0; el._anim.cancel(); el._anim = null; }
  }
  function startScroll(el, w) {
    stopScroll(el);
    const view = el.querySelector('.tr-view'), list = el.querySelector('.tr-scroll');
    if (!view || !list) return;
    [...list.querySelectorAll('[data-clone]')].forEach(n => n.remove());
    const items = [...list.children];
    if (w.scroll === false || list.scrollHeight <= view.clientHeight + 1 || items.length < 2 || !list.animate) { el._progress = 0; if (!el._doneAt) el._doneAt = Date.now(); return; } // nothing to scroll: the cycle is already complete
    const rowH = (items[1] || items[0]).offsetHeight;
    const gapLi = document.createElement('li'); gapLi.className = 'tr-gap'; gapLi.dataset.clone = '1';
    gapLi.style.height = Math.round(rowH) + 'px';
    list.appendChild(gapLi);
    items.forEach(li => { const c = li.cloneNode(true); c.dataset.clone = '1'; list.appendChild(c); });
    const loop = list.children[items.length + 1].offsetTop; // where the repeated list starts
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    const pxPerSec = (rowH + gap) / Math.max(1, +w.speed || 3); // "seconds per row" sets the speed
    el._dur = loop / pxPerSec * 1000;
    el._anim = list.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(' + -loop + 'px)' }], { duration: el._dur, iterations: Infinity, easing: 'linear' });
    // carry on from where it was, so a refresh doesn't jump back to the top
    if (el._progress) el._anim.currentTime = el._progress * el._dur;
    // "wait on the last train": stop scrolling as soon as the last train is fully in view, so the screen can wait there
    if (+w.pause > 0) {
      // the moment the last train's row is fully in view (its bottom edge level with the bottom of the board)
      const last = items[items.length - 1], target = Math.min(loop, Math.max(0, last.offsetTop + last.offsetHeight - view.clientHeight));
      const at = target / pxPerSec * 1000;
      if (el._doneAt) { el._anim.pause(); el._anim.currentTime = at; } // already waiting: stay on the last train after a refresh
      else el._cycT = setTimeout(() => { if (el._anim) { el._anim.pause(); el._anim.currentTime = at; } el._doneAt = Date.now(); }, Math.max(0, at - (el._anim.currentTime || 0)) + 20);
    }
  }

  function paint(el, w, ctx) {
    const key = el.dataset.key, c = key && cache[key];
    if (!c) return;
    const name = (ids[String(w.station || '').trim()] || {}).name;
    if (c.err && !c.data) { el.innerHTML = message(w, ctx, c.err, name); return; }
    if (!c.data) return;
    const { rows, need, catchable } = pickRows(w, ctx, c.data);
    el._rows = rows; el._need = need; el._ok = catchable;
    stopScroll(el);
    const age = c.at ? Math.round((Date.now() - c.at) / 60000) : 0;
    const note = c.err ? 'Couldn’t refresh, showing times from ' + age + ' min ago' : '';
    if (!rows.length) { el.innerHTML = message(w, ctx, (need ? 'No trains you can make' : 'No trains') + (+w.ahead > 0 ? ' in the next ' + w.ahead + ' minutes.' : ' coming up.'), name); return; }
    el.innerHTML = boardHTML(w, ctx, '', rows.map((d, i) => rowHTML(d, i, ctx, need, catchable(d), i === 0)).join(''), name, note);
    sizeBoard(el, w);
    startScroll(el, w);
  }
  // update countdowns in place without disturbing the scroll; repaint when a train has left
  function updateTimes(el, w, ctx) {
    const rows = el._rows; if (!rows) return false;
    if (rows.some(d => mins(d) < 0)) return true;
    el.querySelectorAll('li[data-i]').forEach(li => {
      const d = rows[+li.dataset.i]; if (!d) return;
      const wh = li.querySelector('.tr-when'); if (wh) { const h = whenHTML(d) + thenHTML(d); if (wh.innerHTML !== h) wh.innerHTML = h; }
      const lv = li.querySelector('.tr-lvx'); if (lv) { const h = leaveHTML(d, el._need, el._ok(d)); if (lv.innerHTML !== h) lv.innerHTML = h; }
    });
    return false;
  }

  VS.addon({
    id: 'trains',
    name: 'Sydney Trains departures',
    version: '1.0.0',
    widgets: {
      trains: {
        label: 'Train departures',
        defaults: { w: 46, h: 25, station: 'Redfern', title: 'Trains from', group: 'Every train', following: true, rows: 7, scroll: true, speed: 3, pause: 0, travel: 0, autoWalk: false, hideMissed: true, lines: '', platforms: '', metro: false, ahead: 120, refresh: 60, size: 34 },
        fields: [
          ['station', 'Station (name or stop ID)', 'text'],
          ['title', 'Heading', 'text'],
          ['group', 'Rows', 'sel', ['Every train', 'Exact route', 'Line and direction']],
          ['following', 'Show the following train on the exact same route as “then”', 'chk'],
          ['rows', 'Rows on screen at once', 'num'],
          ['scroll', 'Scroll through the rest in a loop', 'chk'],
          ['speed', 'Scroll speed: seconds per row', 'num'],
          ['pause', 'Once the last train is on screen, wait this many seconds before the next screen (0 = off)', 'num'],
          ['ahead', 'Show trains up to this many minutes ahead (0 = as many as possible)', 'num'],
          ['travel', 'Travel time to the station (minutes, 0 = off)', 'num'],
          ['autoWalk', 'Or estimate the walk from the venue location', 'chk'],
          ['hideMissed', 'Hide trains you can’t get to in time', 'chk'],
          ['lines', 'Only these lines (e.g. T4, T8; empty = all)', 'text'],
          ['platforms', 'Only these platforms (e.g. 1, 2; empty = all)', 'text'],
          ['metro', 'Include Sydney Metro', 'chk'],
          ['refresh', 'Refresh every (seconds, min 45)', 'num'],
          ['size', 'Text size (px)', 'num']
        ],
        render: (w, ctx) => '<div class="tr" style="font-size:calc(var(--k) * ' + (+w.size || 34) + 'px)">' + message(w, ctx, 'Loading departures…', '') + '</div>',
        async mount(el, w, ctx) {
          const draw = async () => {
            try { const { key } = await load(ctx, w); el.dataset.key = key; }
            catch (e) { el.innerHTML = message(w, ctx, e.message || String(e), ''); return; }
            paint(el, w, ctx);
          };
          await draw();
          // keep fetching only while this board is on screen
          const t = setInterval(() => { if (!el.isConnected) { clearInterval(t); stopScroll(el); return; } draw(); }, Math.max(45, +w.refresh || 60) * 1000);
          // re-fit if the screen is resized
          if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!el.isConnected) { ro.disconnect(); return; } if (el._rows) { sizeBoard(el, w); startScroll(el, w); } }); ro.observe(el); }
        },
        // the screen keeps this page up past its time until one full scroll has finished and the wait is over
        hold(el, w) { return +w.pause > 0 && !(el._doneAt && Date.now() - el._doneAt >= w.pause * 1000); },
        // every second: clock and countdowns, in place
        tick(el, w, ctx) {
          const c = el.querySelector('[data-clock]'); if (c) c.textContent = ctx.fmtTime(new Date());
          if (updateTimes(el, w, ctx)) paint(el, w, ctx);
        }
      }
    },
    templates: { trains: { name: 'Train departures', make: W => [W('trains', 0, 0, 48, 27)] } },
    api: { findStations },
    css: `
.w-trains { container-type: size; }
.tr { flex: 1; display: flex; flex-direction: column; gap: .5em; padding: .9em 1.1em .6em; background: linear-gradient(180deg, #0b1a33, #08142a); color: #fff; border-radius: calc(var(--k) * 24px); overflow: hidden; }
.tr-head { display: flex; align-items: center; gap: .6em; }
.tr-t { width: 2.2em; height: 2.2em; display: grid; place-items: center; background: #f6891f; color: #fff; border-radius: .45em; flex: none; }
.tr-t svg { width: 1.5em; height: 1.5em; }
.tr-head > div { display: flex; flex-direction: column; min-width: 0; }
.tr-k { font-size: .6em; opacity: .75; font-weight: 700; }
.tr-head b { font-size: 1.6em; line-height: 1.05; }
.tr-clock { margin-left: auto; font-size: 1.4em; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tr-list { list-style: none; margin: 0; padding: 0; display: grid; gap: .3em; }
.tr-view { flex: 1 1 0; min-height: 0; overflow: hidden; position: relative; -webkit-mask-image: linear-gradient(180deg, #000 92%, transparent); mask-image: linear-gradient(180deg, #000 92%, transparent); }
.tr-scroll { will-change: transform; }
@media (prefers-reduced-motion: reduce) { .tr-view { overflow-y: hidden; } }
.tr-none { list-style: none; }
.tr-list li { display: grid; grid-template-columns: 2.6em minmax(0, 1fr) 3.6em 5em; gap: .6em; align-items: center; padding: .45em .6em; border-radius: .4em; background: rgba(255,255,255,.07); }
.tr-list li.tr-first { background: rgba(255,255,255,.14); font-size: 1.18em; }
.tr-list li.tr-x { opacity: .55; }
.tr-list li.tr-x .tr-dest b { text-decoration: line-through; }
.tr-line { display: grid; place-items: center; height: 1.8em; border-radius: .35em; font-weight: 800; font-size: .9em; color: #fff; }
.tr-dest { display: flex; flex-direction: column; min-width: 0; }
.tr-dest b { font-size: 1.05em; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tr-dest small { font-size: .55em; opacity: .75; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tr-dest em { font-style: normal; color: #ffb547; font-weight: 700; }
.tr-plat { display: flex; flex-direction: column; align-items: center; line-height: 1; }
.tr-plat small { font-size: .45em; opacity: .7; }
.tr-plat b { font-size: 1.2em; }
.tr-when { text-align: right; }
.tr-when { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.05; }
.tr-when b { font-size: 1.25em; font-variant-numeric: tabular-nums; color: #ffd24d; white-space: nowrap; }
.tr-then { font-size: .5em; opacity: .8; white-space: nowrap; margin-top: .15em; }
.tr-walk { font-size: .55em; opacity: .8; margin-top: .15em; }
.tr-dest .tr-go { color: #7dff9a; }
.tr-dest .tr-lv { color: #9fd3ff; }
.tr-dest .tr-miss { color: #ff9d8f; }
.tr-when small { font-size: .5em; color: #fff; opacity: .8; }
.tr-can { color: #ff7a6b !important; font-size: .8em !important; }
.tr-none { padding: 1em; text-align: center; opacity: .8; }
.tr-f { font-size: .45em; opacity: .6; flex: none; }
.tr-head { flex: none; }
.tr-gap { list-style: none; background: none !important; padding: 0 !important; }
@container (max-aspect-ratio: 1/1) {
  .tr-list li { grid-template-columns: 2.4em minmax(0, 1fr) 3.6em; }
  .tr-plat { display: none; }
  .tr-dest b, .tr-dest small { white-space: normal; }
  .tr-head b { font-size: 1.3em; }
  .tr-clock { font-size: 1.1em; }
}
`
  });
})();
