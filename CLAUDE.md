# Roundabout (formerly Venue Scroller) — notes for Claude Code

Digital signage for venues: a **screen** that cycles pages and a **controller** (screen maker) to build them. Static site on GitHub Pages (`https://tymondomanko.github.io/Venue-Scroller/`), plus an optional Cloudflare Worker for data that browsers can't fetch directly. Australian context (Sydney); write Australian English.

**Name:** the app is now called Roundabout (picked 11 Dec 2026, logo = card carousel, `favicon.svg`). Internal identifiers keep the old name on purpose so nothing breaks: `window.VenueScroller` / `VenueScroller.addon`, IndexedDB + BroadcastChannel `venue-scroller`, worker `venue-scroller-data`, and the repo/Pages URLs.

## Layout

```
index.html          screen (player only). index.html#edit redirects to editor.html
editor.html         controller / screen maker ("View screen" opens index.html in a new tab)
js/config.js        site settings: sharedProxy = data worker address (written by the deploy Action)
js/core.js          window.VenueScroller: add-on registry, shared data bus, config + normalise,
                    IndexedDB storage, backups, rendering (draw/fit/tick), page schedules
js/screen.js        player loop, transitions, resume position, BroadcastChannel live updates
js/editor.js        editor UI: pages, drag/resize widgets, inspector built from add-on `fields`,
                    venue dialog, safety-levels dialog, add-ons dialog, backups, Save
addons/basics.js    built-in widgets (text, clock, date, venue, wifi, qr, image, countdown, list, ticker, box) + templates
addons/weather.js   built-in Weather & safety (Open-Meteo + ARPANSA UV + NSW air quality, safety levels, visual design)
addons/radar.js     built-in Rain radar: RainViewer (default), BoM (own worker, FTP), BoM map (experimental, WMTS tiles over OSM)
addons/trains.js    built-in Sydney Trains departures (TfNSW Trip Planner API via the worker)
addons/example-rotator.js   example third-party add-on, loaded by URL
proxy/worker.js     Cloudflare Worker (shared data worker); proxy/server.mjs = same handler on Node
proxy/cw-events.js  Carriageworks What's On scraper behind the worker's /cw/events route (pure parsers + loadEvents)
.github/workflows/deploy-worker.yml   deploys proxy/ to Cloudflare, sets TFNSW secret, writes js/config.js
ADDONS.md           add-on author guide (public API)
```

## Key design decisions (agreed with the user — don't undo without asking)

- **Browser-only storage.** Setup, drafts and the last 20 backups live in IndexedDB. No server-side config. Same-browser tabs update on Save via BroadcastChannel. Backups = setup + added images (assets) only, never looked-up data. Add-on *code* isn't in backups; add-ons are listed by **URL** and reloaded from there on restore.
- **Add-on system.** Built-ins use the same public API as third-party add-ons (`VenueScroller.addon({...})`): widgets (render/mount/tick/uses), templates, data providers, vars, css, normalise. Unknown widget types render a "Missing add-on" box.
- **Layout scales to any screen shape**: 48×27 grid stored as percentages; sizes in "design px" × `--k`; `data-fs` shrinks text to fit, `data-grow` lets it grow. Container queries for portrait layouts.
- **Editor niceties**: used-colour swatches under colour pickers; page settings list the page's widgets (click to select; chips were removed from the left pages card on request); ← page / Esc back from widget settings; Fonts card (`settings.fonts`, `settings.defaultFont`, any Google Font loaded by name; per-widget `font` via core). Countdown `takeover`/`holdAfter` minutes → `def.takeover()`; `VS.takeover()` makes the screen show and hold that page.
- **Page weather rules**: `page.weather` ({on, any, rainNow, rainDay, rainSoon, above, below, uv, wind}) hides a page unless the weather matches; read from `data.weather` in core (`weatherOk`, inside `pageActive`). No weather data yet = the page shows. UV uses Open-Meteo's modelled value.
- **Take-overs**: a widget def may have `takeover(w, ctx)`; the screen holds that page while it returns true (countdown, CW last entry). `uses` may be a function `w => ids` (the radar uses it so BoM sources don't redraw on RainViewer refreshes).
- **Timing**: one standard page time × per-page multiplier. Pages can be scheduled by days/time/date range (venue time zone).
- **Weather source**: Open-Meteo (CC BY 4.0, free non-commercial; businesses add an Open-Meteo API key → `customer-*` hosts). **Not BoM**: BoM's free feeds can't be redistributed (needs a paid Registered User licence) and its open ACCESS model is suspended. UV/air quality are **modelled by Open-Meteo by default**; with a worker they use measured ARPANSA UV / NSW air quality and fall back to modelled.
- **Safety advice** was checked against Cancer Council SunSmart, SafeWork NSW/Comcare, NSW/Qld Health, IPAF/EWPA (EWP 12.5 m/s = 45 km/h at the platform; indoor-only = 0) and NSW air-quality advice. Temperature/UV levels are user-editable (Safety levels dialog). The "very dry" rule was removed at the user's request. "Stay Zooper Doopered" is a deliberate fun tip.
- **Weather page design**: weather-matched sky, drawn SVG icons (no emoji), UV/wind/humidity/air gauges. The old tile layout was removed on request.
- **Shared data worker**: forwards only ARPANSA UV, NSW air quality and two TfNSW endpoints, plus `/cw/events` (Carriageworks What's On scraped and cached 30 min, cache key versioned `v2`) and the BoM radar routes (`/bom/radar/frames`, `/img/…`, `/tileframes` for the map source) (`departure_mon`, `stop_finder`, key added server-side). Also **BoM radar** (`/bom/radar/frames`, `/bom/radar/img/…`) fetched over **FTP** from ftp.bom.gov.au (raw TCP: `cloudflare:sockets` on Workers, `net` in server.mjs); only when the `BOM_RADAR_KEY` secret is set and requests carry `k=<key>` (BoM free = personal/in-house use, not commercial). Radar widget `source: 'BoM (own worker)'`, `bomRadar` (e.g. 71), `bomRange`, `bomKey`. FTP client tested against a mock FTP server via Node only — the Workers socket path is unverified. `DAILY_LIMIT` = **5000** (user's choice), `ALLOWED_ORIGINS` = the GitHub Pages origin, KV counter, rate limit, `/status`.
- **Trains board**: default Rows = *Every train*; the following train is shown as "then N min" only when it's on the **exact same route** (TfNSW `transportation.id` + destination) instead of listing it twice. Nothing pinned; extra rows scroll upwards at a constant speed in a seamless loop with a one-row gap after the last train (Web Animations API; position kept across refreshes). Asks TfNSW for `limit=150` departures (default would be 40); "Show trains up to N minutes ahead" (default 120). Travel-time option (set minutes or estimated walk) → "Leave now / Leave in N min", hides trains you can't make. Test station: **Redfern**.

- **Wi-Fi card** options: network type (WPA / open → `T:nopass`), hidden network (`H:true`), hide password on screen. QR library is bundled at `js/qrcode.min.js` (qrcodejs 1.0.0, MIT; licence in `js/qrcode.LICENSE.txt`), no CDN.

## Still to do / unverified

1. ~~Deploy the worker~~ **Done (11 Dec 2026).** Live at `https://venue-scroller-data.tdomanko.workers.dev` (set in `js/config.js`), KV counter `COUNTER` created, `TFNSW_API_KEY` secret set. The Action redeploys on changes to `proxy/`. Not yet confirmed from a browser: `/status` and real Redfern departures.
2. ~~Enable GitHub Pages~~ **Done**: pages builds are running.
3. **Nothing has been tested against live APIs** (the dev sandbox couldn't reach them). Check with real data: Open-Meteo forecast/air-quality fields, ARPANSA XML parsing (`location[id]`, `index`, `status`), NSW AQ `get_Observations` body/fields, RainViewer tiles, and especially TfNSW `departure_mon` at Redfern (platform parsing from `location.disassembledName`, `transportation.id` direction letter H/R, `isRealtimeControlled`, cancellations via `properties.RealtimeTripStatus`).
4. Line colours for T6 and regional lines (BMT, CCN, SCO, SHL, HUN) in `addons/trains.js` are approximate — confirm against Sydney Trains.
5. Offered but not built: direction ("city-bound") filter for trains; more venue screens (emergency info, wayfinding, room board, photo slideshow, now/next).
6. Train page loop can outlast the page time; suggest a ×3 multiplier or consider auto-extending the page.

## Testing approach used so far

Headless Chromium via Python Playwright, serving the repo through `page.route` and **mocking** every external API (Open-Meteo, worker routes, RainViewer, OSM tiles) with realistic JSON. Screenshots at 1600×900 (16:9-ish), 1024×768, 1680×720 and 608×1080 (portrait). Check `pageerror` events. Syntax: `node --check` on every JS file.

## Conventions

- Plain JS (no build step), one IIFE per file, escape all data with `ctx.esc`/`VS.esc` before it joins HTML.
- Commit messages: short summary line, bullet details.
- Keep README.md and ADDONS.md in step with features.
