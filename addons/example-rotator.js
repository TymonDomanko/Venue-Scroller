/* Example add-on: "Rotating messages".
   Shows one line at a time from a list and fades to the next every few seconds.
   Load it in the screen maker under Add-ons with:  addons/example-rotator.js
   (or the full URL, e.g. https://tymondomanko.github.io/Venue-Scroller/addons/example-rotator.js) */
VenueScroller.addon({
  id: 'example-rotator',
  name: 'Rotating messages',
  version: '1.0.0',
  widgets: {
    rotator: {
      label: 'Rotating messages',
      defaults: { w: 40, h: 5, lines: 'Welcome to {name}\nFree Wi-Fi: {wifi}\nAsk our friendly staff for help', every: 5, size: 72, align: 'center', color: '' },
      fields: [
        ['lines', 'Messages (one per line)', 'area'],
        ['every', 'Seconds per message', 'num'],
        ['size', 'Size (px)', 'num'],
        ['align', 'Align', 'sel', ['left', 'center', 'right']],
        ['color', 'Colour', 'color']
      ],
      // return HTML for the widget. data-fs + calc(var(--k) * …) makes the text scale with the screen.
      render(w, ctx, page) {
        const first = String(w.lines || '').split('\n').find(Boolean) || '';
        return '<div class="rot" data-fs="' + (+w.size || 48) + '" style="font-size:calc(var(--k) * ' + (+w.size || 48) + 'px);text-align:' + ctx.esc(w.align) +
          ';color:' + ctx.esc(w.color || page.ink) + '">' + ctx.esc(ctx.fill(first)) + '</div>';
      },
      // called once a second while the page is on screen
      tick(el, w, ctx) {
        const lines = String(w.lines || '').split('\n').map(s => s.trim()).filter(Boolean);
        if (lines.length < 2) return;
        const n = Math.floor(Date.now() / 1000 / Math.max(1, +w.every || 5)) % lines.length;
        if (el.dataset.n === String(n)) return;
        el.dataset.n = n;
        el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
        el.textContent = ctx.fill(lines[n]);
      }
    }
  },
  // add-ons can bring their own styles
  css: '.rot{display:flex;align-items:center;justify-content:center;font-weight:800;line-height:1.1}.rot.in{animation:rotIn .6s ease}@keyframes rotIn{from{opacity:0;transform:translateY(.3em)}}'
});
