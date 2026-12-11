/* Built-in add-on: the basic widgets and page templates.
   Uses the same public add-on API as any third-party add-on (see ADDONS.md). */
VenueScroller.addon({
  id: 'basics',
  name: 'Basic widgets',
  version: '1.0.0',

  widgets: (() => {
    const ALIGN = ['left', 'center', 'right'], VAL = ['start', 'center', 'end'];
    // scaled font size: `n` is in design px (1920×1080); the core scales and auto-fits it
    const fs = n => 'data-fs="' + (+n || 0) + '" style="font-size:calc(var(--k) * ' + (+n || 0) + 'px);';
    const col = (w, p) => VenueScroller.esc(w.color || p.ink);
    const al = w => 'text-align:' + (w.align || 'left') + ';';
    const cdTarget = w => {
      let t;
      if (w.mode === 'date') t = w.when ? new Date(w.when) : null;
      else { const [h, m] = String(w.time || '').split(':').map(Number); t = new Date(); t.setHours(h || 0, m || 0, 0, 0); }
      return t && !isNaN(t) ? t : null;
    };
    const cdText = (w, ctx) => {
      const t = cdTarget(w);
      if (!t) return '–';
      let s = Math.round((t - Date.now()) / 1000);
      if (s <= 0) return ctx.fill(w.done);
      const d = Math.floor(s / 86400); s %= 86400;
      const p = n => String(n).padStart(2, '0');
      return (d ? d + 'd ' : '') + p(Math.floor(s / 3600)) + ':' + p(Math.floor(s % 3600 / 60)) + ':' + p(s % 60);
    };
    const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
    const drawQR = el => el.querySelectorAll('.qr[data-qr]').forEach(q => {
      q.innerHTML = '';
      const size = Math.max(60, Math.min(q.offsetWidth, q.offsetHeight) || 240);
      if (window.QRCode) { try { new QRCode(q, { text: q.dataset.qr, width: size, height: size, colorDark: '#000', colorLight: '#fff', correctLevel: QRCode.CorrectLevel.M }); return; } catch (e) {} }
      q.textContent = 'QR';
    });
    const wifiOpen = w => w.security === 'Open (no password)';
    const wifiStr = (v, w) => { const e = s => String(s || '').replace(/([\\;,:"])/g, '\\$1'); const open = wifiOpen(w || {}); return 'WIFI:T:' + (open ? 'nopass' : 'WPA') + ';S:' + e(v.wifiName) + ';' + (open ? '' : 'P:' + e(v.wifiPass) + ';') + (w && w.hidden ? 'H:true;' : '') + ';'; };

    return {
      text: {
        label: 'Text', defaults: { w: 24, h: 4, text: 'New text', size: 72, weight: '700', align: 'left', valign: 'center', color: '' },
        fields: [['font', 'Font', 'sel', cfg => ['Page font'].concat((cfg && cfg.settings && cfg.settings.fonts) || [])], ['text', 'Text', 'area'], ['size', 'Size (px)', 'num'], ['weight', 'Weight', 'sel', ['400', '600', '800']], ['align', 'Align', 'sel', ALIGN], ['valign', 'Vertical', 'sel', VAL], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => '<div class="wt" ' + fs(w.size || 48) + 'font-weight:' + ctx.esc(w.weight) + ';' + al(w) + 'color:' + col(w, p) + ';justify-content:' + ({ start: 'flex-start', end: 'flex-end' }[w.valign] || 'center') + '">' + ctx.esc(ctx.fill(w.text)) + '</div>',
        tick: (el, w, ctx) => /\{\w+\}/.test(w.text || '') && setText(el, ctx.fill(w.text))
      },
      clock: {
        label: 'Clock', defaults: { w: 16, h: 5, size: 160, secs: false, h24: false, align: 'left', color: '' },
        fields: [['font', 'Font', 'sel', cfg => ['Page font'].concat((cfg && cfg.settings && cfg.settings.fonts) || [])], ['size', 'Size (px)', 'num'], ['secs', 'Show seconds', 'chk'], ['h24', '24-hour', 'chk'], ['align', 'Align', 'sel', ALIGN], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => '<div class="wt" ' + fs(w.size) + 'font-weight:800;' + al(w) + 'color:' + col(w, p) + ';font-variant-numeric:tabular-nums">' + ctx.esc(ctx.fmtTime(new Date(), w.secs, w.h24)) + '</div>',
        tick: (el, w, ctx) => setText(el, ctx.fmtTime(new Date(), w.secs, w.h24))
      },
      date: {
        label: 'Date', defaults: { w: 22, h: 2, size: 48, fmt: 'long', align: 'left', color: '' },
        fields: [['font', 'Font', 'sel', cfg => ['Page font'].concat((cfg && cfg.settings && cfg.settings.fonts) || [])], ['size', 'Size (px)', 'num'], ['fmt', 'Format', 'sel', ['long', 'short', 'weekday']], ['align', 'Align', 'sel', ALIGN], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => '<div class="wt" ' + fs(w.size) + al(w) + 'color:' + col(w, p) + '">' + ctx.esc(ctx.fmtDate(new Date(), w.fmt)) + '</div>',
        tick: (el, w, ctx) => setText(el, ctx.fmtDate(new Date(), w.fmt))
      },
      venue: {
        label: 'Venue info', defaults: { w: 22, h: 5, size: 36, sName: true, sAddr: true, sCity: true, sPhone: false, sWeb: false, align: 'left', color: '' },
        fields: [['font', 'Font', 'sel', cfg => ['Page font'].concat((cfg && cfg.settings && cfg.settings.fonts) || [])], ['size', 'Size (px)', 'num'], ['sName', 'Name', 'chk'], ['sAddr', 'Address', 'chk'], ['sCity', 'Suburb', 'chk'], ['sPhone', 'Phone', 'chk'], ['sWeb', 'Website', 'chk'], ['align', 'Align', 'sel', ALIGN], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => {
          const v = ctx.venue;
          const rows = [w.sName && ['b', v.name], w.sAddr && ['', v.address], w.sCity && ['', v.city], w.sPhone && ['', v.phone], w.sWeb && ['', v.website]].filter(r => r && r[1]);
          return '<div class="wt col" ' + fs(w.size) + al(w) + 'color:' + col(w, p) + '">' + rows.map(r => '<div class="' + r[0] + '">' + ctx.esc(r[1]) + '</div>').join('') + '</div>';
        }
      },
      wifi: {
        label: 'Wi-Fi card', defaults: { w: 22, h: 10, size: 44, color: '', security: 'Password (WPA)', hidden: false, hidePass: false },
        fields: [['size', 'Size (px)', 'num'], ['security', 'Network type', 'sel', ['Password (WPA)', 'Open (no password)']], ['hidden', 'Hidden network (not broadcast)', 'chk'], ['hidePass', 'Hide password on screen (QR still joins)', 'chk'], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => {
          const showPass = !wifiOpen(w) && !w.hidePass;
          return '<div class="wifi" ' + fs(w.size) + 'color:' + col(w, p) + '"><div class="qr" data-qr="' + ctx.esc(wifiStr(ctx.venue, w)) + '"></div><div><span class="k">' + (wifiOpen(w) ? 'Free open Wi-Fi' : 'Free Wi-Fi') + '</span><div class="b">' + ctx.esc(ctx.venue.wifiName) + '</div>' + (w.hidden ? '<span class="k">Hidden network – scan to join</span>' : '') + (showPass ? '<span class="k">Password</span><div class="b">' + ctx.esc(ctx.venue.wifiPass) + '</div>' : '') + '</div></div>';
        },
        mount: drawQR
      },
      qr: {
        label: 'QR code', defaults: { w: 8, h: 9, value: 'https://{website}', label: 'Scan me', color: '' },
        fields: [['value', 'Link or text', 'text'], ['label', 'Caption', 'text'], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => '<div class="qrw" style="color:' + col(w, p) + '"><div class="qr" data-qr="' + ctx.esc(ctx.fill(w.value)) + '"></div><div>' + ctx.esc(ctx.fill(w.label)) + '</div></div>',
        mount: drawQR
      },
      image: {
        label: 'Image', defaults: { w: 16, h: 10, src: '', fit: 'cover', radius: 0 }, fields: [['src', 'Image', 'img'], ['fit', 'Fit', 'sel', ['cover', 'contain']], ['radius', 'Corner (px)', 'num']],
        render: (w, ctx) => ctx.asset(w.src) ? '<img src="' + ctx.esc(ctx.asset(w.src)) + '" alt="" style="object-fit:' + ctx.esc(w.fit) + ';border-radius:calc(var(--k) * ' + (+w.radius || 0) + 'px)">' : '<div class="ph">Add an image</div>'
      },
      countdown: {
        label: 'Countdown', defaults: { w: 24, h: 5, mode: 'daily', time: '23:00', when: '', size: 140, done: 'Now!', takeover: 0, takeStyle: 'Full screen', holdAfter: 1, align: 'left', color: '' },
        fields: [['font', 'Font', 'sel', cfg => ['Page font'].concat((cfg && cfg.settings && cfg.settings.fonts) || [])], ['mode', 'Count to', 'sel', ['daily', 'date']], ['time', 'Time each day', 'time'], ['when', 'Date & time', 'datetime'], ['done', 'Text when reached', 'text'],
          ['takeover', 'Take over the screen this many minutes before zero (0 = off)', 'num'], ['takeStyle', 'During the take-over show it as', 'sel', ['Full screen', 'Picture-in-picture', 'Ticker']], ['holdAfter', 'Then keep it on screen this many minutes after zero', 'num'], ['size', 'Size (px)', 'num'], ['align', 'Align', 'sel', ALIGN], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => '<div class="wt" ' + fs(w.size) + 'font-weight:800;' + al(w) + 'color:' + col(w, p) + ';font-variant-numeric:tabular-nums">' + ctx.esc(cdText(w, ctx)) + '</div>',
        tick: (el, w, ctx) => setText(el, cdText(w, ctx)),
        brief: (w, ctx) => cdText(w, ctx), // one line of text for the ticker style
        // hold this page on screen from `takeover` minutes before zero until `holdAfter` minutes after
        takeover: w => { if (!(+w.takeover > 0)) return false; const t = cdTarget(w); if (!t) return false; const m = (t - Date.now()) / 60000; return m <= +w.takeover && m >= -(+w.holdAfter || 0); }
      },
      list: {
        label: 'Schedule list', defaults: { w: 30, h: 14, items: '7:00 pm | Doors open\n8:00 pm | Main act', size: 48, color: '' },
        fields: [['font', 'Font', 'sel', cfg => ['Page font'].concat((cfg && cfg.settings && cfg.settings.fonts) || [])], ['items', 'Rows (time | item, one per line)', 'area'], ['size', 'Size (px)', 'num'], ['color', 'Colour', 'color']],
        render: (w, ctx, p) => '<div class="lst" ' + fs(w.size) + 'color:' + col(w, p) + '">' + String(w.items || '').split('\n').filter(Boolean).map(l => { const [a, b] = l.split('|'); return b == null ? '<div><span></span><b>' + ctx.esc(ctx.fill(a)) + '</b></div>' : '<div><span style="color:' + ctx.esc(p.accent) + '">' + ctx.esc(a.trim()) + '</span><b>' + ctx.esc(ctx.fill(b.trim())) + '</b></div>'; }).join('') + '</div>'
      },
      ticker: {
        label: 'Ticker', defaults: { w: 48, h: 2, x: 0, y: 25, text: 'Welcome to {name}', size: 40, speed: 25, bg: '#000000', color: '#ffffff' },
        fields: [['font', 'Font', 'sel', cfg => ['Page font'].concat((cfg && cfg.settings && cfg.settings.fonts) || [])], ['text', 'Text', 'text'], ['size', 'Size (px)', 'num'], ['speed', 'Seconds per loop', 'num'], ['bg', 'Background', 'color'], ['color', 'Text colour', 'color']],
        render: (w, ctx) => { const t = ctx.esc(ctx.fill(w.text)); return '<div class="tick" style="background:' + ctx.esc(w.bg) + ';color:' + ctx.esc(w.color) + ';font-size:calc(var(--k) * ' + (+w.size) + 'px)"><div style="animation-duration:' + Math.max(3, +w.speed || 20) + 's"><span>' + t + '</span><span>' + t + '</span></div></div>'; }
      },
      box: {
        label: 'Panel', defaults: { w: 20, h: 10, bg: '#ffffff', op: 0.12, radius: 24 }, fields: [['bg', 'Colour', 'color'], ['op', 'Opacity (0–1)', 'num'], ['radius', 'Corner (px)', 'num']],
        render: (w, ctx) => '<div class="box" style="background:' + ctx.esc(w.bg) + ';opacity:' + (+w.op) + ';border-radius:calc(var(--k) * ' + (+w.radius || 0) + 'px)"></div>'
      }
    };
  })(),

  // page templates: make(widget) returns a list of widgets; widget(type, x, y, w, h, props)
  templates: {
    blank: { name: 'Blank', make: () => [] },
    welcome: { name: 'Welcome', make: W => [
      W('text', 2, 2, 30, 2, { text: 'Welcome to', size: 56, weight: '400' }),
      W('text', 2, 4, 44, 6, { text: '{name}', size: 150, weight: '800' }),
      W('venue', 2, 12, 22, 4, { sName: false, size: 40 }),
      W('clock', 30, 16, 16, 5, { align: 'right' }),
      W('date', 24, 21, 22, 2, { align: 'right' }),
      W('ticker', 0, 25, 48, 2, { text: 'Free Wi-Fi: {wifi}  ·  Password: {password}  ·  {website}' })] },
    schedule: { name: "Today's schedule", make: W => [
      W('text', 2, 1, 30, 4, { text: "What's on today", size: 96, weight: '800' }),
      W('date', 2, 5, 22, 2, { size: 40 }),
      W('list', 2, 8, 34, 17, { items: '10:00 am | Doors open\n11:30 am | Kids workshop\n1:00 pm | Live music on the lawn\n3:30 pm | Guided tour\n6:00 pm | Venue closes', size: 52 }),
      W('clock', 36, 1, 10, 3, { size: 80, align: 'right' })] },
    wifi: { name: 'Wi-Fi', make: W => [
      W('text', 3, 3, 40, 4, { text: 'Get online', size: 120, weight: '800' }),
      W('wifi', 3, 9, 34, 13, { size: 64 })] },
    countdown: { name: 'Countdown', make: W => [
      W('text', 3, 6, 42, 3, { text: 'Last entry in', size: 72, align: 'center' }),
      W('countdown', 3, 10, 42, 7, { time: '17:30', size: 220, align: 'center', done: 'Last entry has closed' })] },
    notice: { name: 'Notice', make: W => [
      W('box', 2, 2, 44, 20, { bg: '#000000', op: 0.15, radius: 40 }),
      W('text', 5, 4, 38, 10, { text: 'Please keep exits clear', size: 130, weight: '800' }),
      W('text', 5, 14, 38, 6, { text: 'Ask any staff member if you need help.', size: 56, weight: '400' }),
      W('ticker', 0, 25, 48, 2, { text: '{name}  ·  {address}, {city}  ·  {phone}' })] }
  }
});
