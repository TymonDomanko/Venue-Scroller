# Venue Scroller

Digital signage for a venue. A screen cycles through pages automatically, and you build those pages in a built-in screen maker.

- **Player**: open the site on the screen's browser and go full screen. Move the mouse (or tap) to show the controls. Keys: ← → to change page, space to pause.
- **Screen maker**: open `#edit` (or tap **Edit screens**). Add pages from templates, then drag widgets around a 1920×1080 canvas.

## Timing

Set one **standard page time** (for example 12 s). Each page has a **multiplier** (×0.25 to ×5), so a ×2 page shows for 24 s and a ×0.5 page for 6 s. The sidebar shows how long the full loop takes.

## Widgets

Text · Clock · Date · Venue info · **Weather & safety** · Wi-Fi card (with join QR code) · QR code · Image · Countdown · Schedule list · Ticker · Panel

Text, tickers and QR codes can use venue data that is filled in live:
`{name}` `{address}` `{city}` `{phone}` `{website}` `{wifi}` `{password}` `{date}` `{time}` `{temp}`

## Weather & safety page

- **Weather**: Bureau of Meteorology (temperature, feels-like, humidity, wind and gusts, daily forecast, UV forecast, fire danger, warnings)
- **Live UV**: ARPANSA's real-time UV network (nearest monitoring city)
- **Air quality**: NSW air-quality monitoring network (nearest station within 60 km; NSW only)

It shows quick tips (hot-weather tips from 26° feels-like, sun tips from UV 3, both editable per widget), a status (All good / Take care / Caution / Danger) and up to five plain-language actions, covering heat, humidity, wind (elevating work platforms, banners, A-frames), UV, fire danger, rain, air quality and active BoM warnings. Data refreshes every 10 minutes, and the last good reading is kept if a source drops out.

The advice is general guidance. Always follow official BoM warnings, emergency services and your site's own safety procedures.

### Setting the location

Screen maker → **Venue & data** → search your suburb under *Weather location (BoM)*.

### The data proxy (usually needed)

Browsers block a web page from reading another site's data unless that site allows it. The BoM, ARPANSA and NSW feeds may not allow it, so this repo includes a tiny proxy that fetches **only those three feeds** and caches them for 5 minutes.

**Option A: Cloudflare Worker (free)**
1. Cloudflare dashboard → Workers & Pages → Create → *Hello World* worker.
2. Replace its code with `proxy/worker.js` and deploy.
3. Paste the worker URL (e.g. `https://venue-data.you.workers.dev`) into **Venue & data → Data proxy URL**, then press **Test data sources**.

**Option B: your own server (Node 18+ or Docker)**
```sh
docker run -d --name venue-proxy --restart unless-stopped -p 8787:8787 \
  -v /path/to/Venue-Scroller/proxy:/app node:20-alpine node /app/server.mjs
```
Then use `http://<server-ip>:8787` as the proxy URL. Use HTTPS (for example through a reverse proxy) if the signage page is served over HTTPS.

BoM's location API is the one its own website uses. It is not an official public API, and BoM asks people to get permission before reusing it. For commercial use, contact BoM or use their registered data feeds.

## Publishing changes to screens

Settings live in `config.json` in this repo. Every screen checks it every 2 minutes and switches over to new versions without a reload.

1. Create a GitHub **fine-grained personal access token** for this repository only, with *Contents: Read and write*.
2. Screen maker → **Venue & data** → paste it under *Publishing* (it's saved only in that browser).
3. Press **Publish to screens**.

Without a token, **Publish** saves to that one browser (other tabs in the same browser update instantly). You can also download `config.json` and commit it yourself.

## Files

```
index.html        player + editor
css/app.css
js/widgets.js     widget types and rendering
js/data.js        BoM / ARPANSA / NSW air quality + safety rules
js/app.js         player, screen maker, publishing
proxy/            CORS proxy (Cloudflare Worker or Node)
```
