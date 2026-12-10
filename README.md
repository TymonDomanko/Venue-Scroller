# Venue Scroller

Digital signage for a venue. A screen cycles through pages automatically, and you build those pages in a built-in screen maker.

- **Screen** (`index.html`): open the site on the screen's browser and go full screen. Move the mouse (or tap) to show the controls. Keys: ← → to change page, space to pause. It only plays, with no editing code, so it stays light.
- **Controller / screen maker** (`editor.html`): add pages from templates, then drag widgets around. **View screen** opens the screen in a new tab, and every **Save** updates it straight away.
- **Add-ons**: widgets, page templates and live data all come from add-ons, including the built-in ones. Load extra add-ons by URL under **Add-ons**. See [ADDONS.md](ADDONS.md) to write your own.
- **Fits any screen**: pages fill the whole display whatever its shape (16:9, 16:10, 4:3, ultrawide or portrait). Positions are proportional, text scales with the screen and shrinks if it would overflow. Use *Preview screen shape* in the editor to check a layout on your screen's shape.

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

It shows quick tips, a status (All good / Take care / Caution / Danger) and up to five plain-language actions, covering heat, humidity, wind (elevating work platforms, banners, A-frames), UV, fire danger, rain, air quality and active BoM warnings. Data refreshes every 10 minutes, and the last good reading is kept if a source drops out.

The advice is general guidance. Always follow official BoM warnings, emergency services and your site's own safety procedures.

### Safety levels (editable)

Screen maker → **Safety levels**. Temperature and UV each have a list of levels, and you can add as many as you like. Each level has:

- a trigger: temperature *at or above* (heat) or *at or below* (cold), or UV *at or above*
- a name (e.g. "Very hot") and a severity: **Info** (tips only), **Take care**, **Caution** or **Danger**, which sets the page's status colour
- the action shown on screen (optional) and its tips, one per line

The highest level reached is used. Temperature can compare against feels-like or air temperature. The defaults are Warm 26°, Hot 30°, Very hot 35°, Extreme heat 40° and Cold 8°, plus UV Moderate 3, High 6, Very high 8 and Extreme 11. **Reset to defaults** puts them back.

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

## Saving and backups

Everything is stored **in the browser** (IndexedDB), and nothing is sent anywhere. Run the screen and the screen maker in the same browser: press **Save** in the screen maker and any screen tab open in that browser updates straight away.

- **What's in a backup**: your setup (pages, widgets, timing, venue details, safety levels) plus the images you've added, stored as separate files inside the backup. Looked-up data (weather, UV, air quality) is never included.
- **Automatic backups**: every save also keeps a snapshot. The last 20 are listed under **Venue & data → Backups**, each with a **Restore** button.
- **Backup file**: **Download backup** saves a `.json` file. **Restore from file** loads one, which is how you copy a setup to another screen or recover after the browser's data is cleared. Restoring a file first backs up what's there.
- Restored setups show in the editor first. Press **Save** to put them on screen.

## Files

```
index.html             the screen (player only)
editor.html            the controller (screen maker)
js/core.js             shared core: add-on registry, data, config, storage, backups, rendering
js/screen.js           player
js/editor.js           screen maker
addons/basics.js       built-in widgets and page templates
addons/weather.js      built-in Weather & safety (BoM, ARPANSA UV, NSW air quality)
addons/example-rotator.js   example add-on to copy
css/app.css
proxy/                 CORS proxy for the weather feeds (Cloudflare Worker or Node)
```
