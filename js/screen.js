/* The screen: plays the saved pages. No editing code lives here. */
(async function () {
  'use strict';
  const VS = window.VenueScroller, $ = s => document.querySelector(s);
  const box = $('#layers'), bar = $('#bar i');
  let S = await VS.boot();
  let list = [], i = 0, t0 = 0, dur = 0, paused = false, pausedAt = 0, cur = null, lastPos = 0;

  const pages = () => S.pages.filter(p => p.enabled && (p.widgets || []).length && VS.pageActive(p, S));
  const durOf = p => Math.max(2, S.settings.base * (+p.mult || 1)) * 1000;

  function show(n, resume) {
    list = pages();
    $('#pEmpty').hidden = !!list.length;
    if (!list.length) { box.innerHTML = ''; cur = null; dur = 30000; t0 = Date.now(); return; }
    i = (n + list.length) % list.length;
    const p = list[i], st = document.createElement('div');
    st.className = 'stage t-' + S.settings.transition;
    box.appendChild(st);
    VS.draw(st, p);
    VS.fit(box, st);
    requestAnimationFrame(() => requestAnimationFrame(() => st.classList.add('in')));
    const old = cur; cur = st;
    if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 900); }
    dur = durOf(p); t0 = Date.now() - (resume || 0);
  }
  let holding = null;
  function frame() {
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
    if (!paused && el >= dur) show(i + 1);
    else if (!paused && list[i] && !VS.pageActive(list[i], S) && el > 2000) show(i + 1); // its time slot just ended
    if (list[i] && Date.now() - lastPos > 2000) { lastPos = Date.now(); VS.ls.set('vs-pos', { id: list[i].id, el, at: lastPos }); }
  }
  function restart(keep) {
    const id = list[i] && list[i].id, el = Date.now() - t0;
    list = pages();
    const k = keep ? list.findIndex(p => p.id === id) : -1;
    show(k >= 0 ? k : 0, k >= 0 ? Math.min(el, durOf(list[k]) - 1000) : 0);
  }

  // resume where we were if the screen reloaded in the last minute
  const pos = VS.ls.get('vs-pos'); list = pages();
  let n0 = 0, e0 = 0;
  if (pos) { const k = list.findIndex(p => p.id === pos.id); if (k >= 0) { n0 = k; if (Date.now() - pos.at < 60000) e0 = Math.min(pos.el, durOf(list[k]) - 1000); } }
  show(n0, e0);
  setInterval(frame, 200);
  setInterval(() => { if (cur) VS.tick(cur); }, 1000);
  VS.subscribe(id => { if (cur) VS.refreshData(cur, id); });
  window.addEventListener('resize', () => { if (cur) VS.fit(box, cur); });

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
