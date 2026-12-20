/* The screen: plays the saved pages. No editing code lives here. */
(async function () {
  'use strict';
  const VS = window.VenueScroller, $ = s => document.querySelector(s);
  const box = $('#layers'), bar = $('#bar i');
  let S = await VS.boot();
  let list = [], i = 0, t0 = 0, dur = 0, paused = false, pausedAt = 0, cur = null, lastPos = 0;

  const pages = () => S.pages.filter(p => p.enabled && (p.widgets || []).length && VS.pageActive(p, S));
  const durOf = p => Math.max(2, S.settings.base * (+p.mult || 1)) * 1000;

  // The next page is drawn (invisibly) a little before its turn, so its images and radar tiles are loaded when it fades in.
  let prep = null;
  const PRELOAD_MAX = 15000, WAIT_MAX = 8000, HOLD_MAX = 30 * 60000;
  function stageFor(p) {
    const st = document.createElement('div');
    st.className = 'stage t-' + S.settings.transition;
    box.appendChild(st);
    VS.draw(st, p);
    VS.fit(box, st);
    return st;
  }
  function drop() { if (prep) { prep.st.remove(); prep = null; } }
  function ahead() {
    if (list.length < 2) return;
    const p = list[(i + 1) % list.length];
    if (prep && prep.id === p.id) return;
    drop(); prep = { id: p.id, st: stageFor(p) };
  }
  // still loading: an image that hasn't finished, or a widget that flags itself busy (the BoM radar fetching its tiles)
  const loading = st => Array.from(st.querySelectorAll('img')).some(im => !im.complete) || Array.from(st.querySelectorAll('*')).some(e => e._busy);

  function show(n, resume) {
    list = pages();
    $('#pEmpty').hidden = !!list.length;
    if (!list.length) { box.innerHTML = ''; cur = null; dur = 30000; t0 = Date.now(); return; }
    i = (n + list.length) % list.length;
    const p = list[i];
    let st;
    if (prep && prep.id === p.id) { st = prep.st; prep = null; VS.tick(st); } // already drawn and loaded in the background
    else { drop(); st = stageFor(p); }
    requestAnimationFrame(() => requestAnimationFrame(() => st.classList.add('in')));
    const old = cur; cur = st;
    if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 900); }
    dur = durOf(p); t0 = Date.now() - (resume || 0);
  }
  // picture-in-picture and ticker take-overs: the loop keeps running and only that widget is overlaid
  const ovs = {}; // key -> {el, st?, tx?}
  const player = $('#player');
  function syncOverlays() {
    const want = {};
    VS.overlays(S).forEach(o => { if (!(cur && cur._page.id === o.page.id)) want[o.mode + ':' + o.w.id] = o; });
    Object.keys(ovs).forEach(k => { if (!want[k]) { ovs[k].el.remove(); delete ovs[k]; } });
    Object.keys(want).forEach(k => {
      const o = want[k], d = VS.widgets[o.w.type];
      if (o.mode === 'pip' && !ovs[k]) {
        const el = document.createElement('div'), st = document.createElement('div');
        el.className = 'pip'; st.className = 'stage in'; el.appendChild(st); player.appendChild(el);
        VS.draw(st, Object.assign({}, o.page, { widgets: [Object.assign({}, o.w, { x: 0, y: 0, w: VS.COLS, h: VS.ROWS, align: 'center' })] }));
        ovs[k] = { el, st }; VS.fit(el, st);
      } else if (o.mode === 'ticker') {
        let text = ''; try { text = d && d.brief ? String(d.brief(o.w, VS.ctx()) || '') : ''; } catch (e) {}
        if (!text) { if (ovs[k]) { ovs[k].el.remove(); delete ovs[k]; } return; }
        if (!ovs[k]) {
          const el = document.createElement('div'); el.className = 'tkr';
          el.style.background = o.page.accent || '#ff4f00'; el.style.color = o.page.bg || '#000';
          el.innerHTML = '<div class="tick"><div style="animation-duration:' + Math.max(12, Math.round(text.length * 0.25)) + 's"><span></span><span></span></div></div>';
          player.appendChild(el); ovs[k] = { el, tx: '' };
        }
        if (ovs[k].tx !== text) { ovs[k].tx = text; el_spans(ovs[k].el).forEach(x => { x.textContent = text; }); }
      }
    });
    const tk = Object.keys(ovs).some(k => k.startsWith('ticker:'));
    Object.keys(ovs).forEach(k => { if (k.startsWith('pip:')) ovs[k].el.style.bottom = tk ? '12vh' : '3vh'; });
  }
  const el_spans = el => Array.from(el.querySelectorAll('span'));
  let holding = null;
  function frame() {
    syncOverlays();
    // a countdown (or other widget) can take over: show its page and hold it there
    const tk = VS.takeover(S);
    if (tk) {
      const k = list.findIndex(p => p.id === tk.id);
      if (k >= 0) {
        if (!cur || cur._page.id !== tk.id) show(k);
        holding = tk.id; t0 = Date.now(); bar.style.width = '0%';
        return;
      }
    } else if (holding) { holding = null; show(i + 1); return; }
    const el = paused ? pausedAt : Date.now() - t0;
    bar.style.width = Math.min(100, el / dur * 100) + '%';
    bar.parentElement.hidden = !S.settings.bar;
    if (!paused && !prep && list.length > 1 && el >= dur - Math.min(PRELOAD_MAX, dur * 0.6)) ahead();
    if (!paused && el >= dur) {
      // hold the current page (up to a few seconds) until the next one has finished loading
      const nx = list[(i + 1) % list.length];
      if (cur && VS.holdPage(cur) && el < dur + HOLD_MAX) { /* a widget is finishing something: stay */ }
      else if (!(prep && nx && prep.id === nx.id && loading(prep.st) && el < dur + WAIT_MAX)) show(i + 1);
    }
    else if (!paused && list[i] && !VS.pageActive(list[i], S) && el > 2000) show(i + 1); // its time slot just ended
    if (list[i] && Date.now() - lastPos > 2000) { lastPos = Date.now(); VS.ls.set('vs-pos', { id: list[i].id, el, at: lastPos }); }
  }
  function restart(keep) {
    const id = list[i] && list[i].id, el = Date.now() - t0;
    list = pages();
    drop();
    const k = keep ? list.findIndex(p => p.id === id) : -1;
    show(k >= 0 ? k : 0, k >= 0 ? Math.min(el, durOf(list[k]) - 1000) : 0);
  }

  // resume where we were if the screen reloaded in the last minute
  const pos = VS.ls.get('vs-pos'); list = pages();
  let n0 = 0, e0 = 0;
  if (pos) { const k = list.findIndex(p => p.id === pos.id); if (k >= 0) { n0 = k; if (Date.now() - pos.at < 60000) e0 = Math.min(pos.el, durOf(list[k]) - 1000); } }
  show(n0, e0);
  setInterval(frame, 200);
  setInterval(() => { if (cur) VS.tick(cur); Object.values(ovs).forEach(o => o.st && VS.tick(o.st)); }, 1000);
  VS.subscribe(id => { if (cur) VS.refreshData(cur, id); if (prep) VS.refreshData(prep.st, id); Object.values(ovs).forEach(o => o.st && VS.refreshData(o.st, id)); });
  window.addEventListener('resize', () => { if (cur) VS.fit(box, cur); Object.values(ovs).forEach(o => o.st && VS.fit(o.el, o.st)); });

  // the controller saved in this browser: pick up the new setup straight away
  if (VS.chan) VS.chan.onmessage = async e => {
    if (e.data !== 'saved') return;
    const c = await VS.store.get('config'); if (!c) return;
    const urls = a => (a || []).filter(x => x.on !== false).map(x => x.url).join('\n');
    if (urls(c.addons) !== urls(S.addons)) { location.reload(); return; } // add-ons changed: start fresh
    S = VS.config = VS.normalise(c);
    VS.restartProviders();
    restart(true);
  };

  // controls
  function pause() { paused = !paused; if (paused) pausedAt = Date.now() - t0; else t0 = Date.now() - pausedAt; $('#pPause').textContent = paused ? '▶' : '❚❚'; }
  $('#pNext').onclick = () => show(i + 1);
  $('#pPrev').onclick = () => show(i - 1);
  $('#pPause').onclick = pause;
  $('#pFull').onclick = () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen()).catch(() => {}); };
  document.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') show(i + 1); else if (e.key === 'ArrowLeft') show(i - 1); else if (e.key === ' ') { e.preventDefault(); pause(); }
  });
  let hideT;
  const wake = () => { document.body.classList.add('awake'); clearTimeout(hideT); hideT = setTimeout(() => document.body.classList.remove('awake'), 3000); };
  ['mousemove', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, wake, { passive: true }));
  wake();
})();
