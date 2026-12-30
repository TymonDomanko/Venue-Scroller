# Writing Roundabout add-ons

An add-on is one JavaScript file that calls `VenueScroller.addon({...})`. It can add **widgets**, **page templates**, **live data** and **`{placeholders}`** for text. The built-in widgets work the same way, so read `addons/basics.js` and `addons/weather.js` for real examples, and copy `addons/example-rotator.js` to start.

## Loading

Screen maker → **Add-ons** → paste the file's URL → **Add** → **Save**.

- Any URL the browser can load works: a GitHub Pages file, a raw file on your own server, or a path relative to the site (`addons/my-addon.js`).
- The list of add-on URLs is saved in the setup, so **backups restore add-ons by loading them again from their URLs**. The code itself isn't stored in backups, so keep the URL working.
- A page that uses a widget from an add-on that isn't loaded shows a "Missing add-on" box instead of breaking.
- Add-on code runs with full access to the app. Only add add-ons you trust.

## The shape of an add-on

```js
VenueScroller.addon({
  id: 'tide-times',            // unique, never change it once in use
  name: 'Tide times',
  version: '1.0.0',

  widgets: {
    tides: {
      label: 'Tide times',
      defaults: { w: 16, h: 8, size: 40, station: 'Sydney', color: '' }, // w/h on a 48×27 grid
      fields: [                 // the screen maker builds the settings panel from these
        ['station', 'Tide station', 'text'],
        ['token', 'Access key', 'password'],   // dots instead of letters, can't be copied from the box
        ['size', 'Size (px)', 'num'],
        ['color', 'Colour', 'color'],
        ['tz', 'Time zone', 'text', null, w => w.size > 20]   // optional 5th item: show this field only when it returns true
      ],
      uses: ['tides'],          // re-render when this data id changes (or a function w => ['tides'] to decide per widget)
      render(w, ctx, page) { return '<div>…</div>'; },   // required: return HTML
      mount(el, w, ctx) {},     // optional: after the HTML is on the page
      tick(el, w, ctx) {},      // optional: every second while showing
      takeover(w, ctx) { return false; },  // optional: return true to make the screen show this widget's page and hold it there (and add a takeStyle select field to let users overlay instead)
      hold(el, w, ctx) { return false; },  // optional: return true to keep the page on screen past its time (capped at 30 min)
      brief(w, ctx) { return 'text'; }    // optional: one line of text, used when the user picks the Ticker take-over style
    }
  },

  templates: {                  // optional: shown in "Add page"
    tides: { name: 'Tides', make: W => [W('tides', 2, 2, 44, 22)] }   // W(type, x, y, w, h, props)
  },

  data: {                       // optional: shared data any widget can read with ctx.data('tides')
    id: 'tides', every: 900,    // seconds between fetches
    async fetch(ctx) { return { /* … */ }; }
  },
  // Fetching is on demand: a provider only runs while a widget lists its id in `uses` (an array, or w => ids).
  // Optional: always: true (run even with no widget, e.g. if you feed vars or page rules),
  // cache: false (you cache it yourself), sig: ctx => string (extra settings that make cached data stale).
  // Results are kept in localStorage, so reloads and other tabs reuse them until about `every` seconds old.

  vars: { tide: ctx => 'High 3:42 pm' },   // optional: {tide} in any text widget
  css: '.my-class { … }',                  // optional: styles, added once
  normalise(config, ctx) {}                // optional: migrate or default your settings
});
```

### Field types

| Kind | Control | Stored as |
|---|---|---|
| `text` | one-line text | string |
| `area` | multi-line text | string |
| `num` | number | number |
| `chk` | checkbox | boolean |
| `sel` | dropdown (4th item: list of options) | string |
| `color` | colour picker | `#rrggbb` |
| `time` | time picker | `HH:MM` |
| `datetime` | date & time | `YYYY-MM-DDTHH:MM` |
| `img` | image upload (saved with the setup and in backups) | `asset:<id>` (use `ctx.asset(value)` to get a URL) |

### Sizing so it scales on any screen

Pages fill whatever display they're on. Design as if the screen were 1920×1080, then:

- write sizes as `calc(var(--k) * 40px)`, where `--k` is the screen's scale
- add `data-fs="40"` to a text element, and the core will shrink it if the text would overflow its box
- add `data-grow="2"` as well to let it grow up to 2× to fill spare room (e.g. on a portrait screen)
- use a CSS container query on `.w-yourtype { container-type: size; }` to change layout for tall boxes

### `ctx` — helpers you get

| | |
|---|---|
| `ctx.venue` | venue name, address, city, phone, website, wifiName, wifiPass, tz, proxy |
| `ctx.esc(s)` | escape text for HTML. **Always escape** anything from settings or data |
| `ctx.fill(s)` | replace `{name}`, `{time}`, `{wifi}` and other placeholders |
| `ctx.fmtTime(d, secs, h24)`, `ctx.fmtDate(d, 'long'\|'short'\|'weekday')` | venue-time-zone formatting |
| `ctx.data(id)` | latest value from a data add-on, e.g. `ctx.data('weather')` |
| `ctx.addonSettings(id)` | a settings object for your add-on, saved with the setup and in backups |
| `ctx.station()` | `{ id, key }` of the weather station already entered in the setup (blank id = none), so a widget can reuse it |
| `ctx.wxGradient(metric, value, min?, max?)` | a CSS gradient for a weather value; metric is `temp`, `wind`, `humidity`, `uv` or `rain`; null if there is no value |
| `ctx.asset(src)` | URL for an uploaded image |
| `ctx.setData(id, value)` | publish shared data from code that isn't a data provider |
| `ctx.proxy` | the data worker in use (the venue's own, else the shared one). It only forwards the sources it allows |
| `ctx.api` | API version (currently `1`) |

### Fetching data

Browsers block reading most other websites unless the site allows it (CORS). Use APIs that allow it. The shared data worker only forwards its own built-in sources, so an add-on needing another source should ask venues to run their own worker (copy `proxy/worker.js` and add a route). Don't put secret API keys in an add-on, because anyone can read the file.
