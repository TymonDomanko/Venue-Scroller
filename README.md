# Roundabout

Digital signage for a venue. A screen cycles through pages automatically, and you build those pages in a built-in screen maker.

- **Screen** (`index.html`): open the site on the screen's browser and go full screen. Move the mouse (or tap) to show the controls. Keys: ← → to change page, space to pause. It only plays, with no editing code, so it stays light.
- **Controller / screen maker** (`editor.html`): add pages from templates, then drag widgets around. **View screen** opens the screen in a new tab, and every **Save** updates it straight away.
- **Add-ons**: widgets, page templates and live data all come from add-ons, including the built-in ones. Load extra add-ons by URL under **Add-ons**. See [ADDONS.md](ADDONS.md) to write your own.
- **Fits any screen**: pages fill the whole display whatever its shape (16:9, 16:10, 4:3, ultrawide or portrait). Positions are proportional, text scales with the screen and shrinks if it would overflow. Use *Preview screen shape* in the editor to check a layout on your screen's shape.

## Screen maker tips

- **Widgets on a page**: page settings list the page's widgets; click one to jump straight to it. In widget settings, **← page name** (or **Esc**) goes back to the page.
- **Colours**: under every colour picker are swatches of colours already used in the setup, most used first.
- **Fonts**: the Fonts card lists your standard fonts. Add any Google Font by name, pick the default for new pages, and choose a font per page or per text widget ("Page font" follows the page).

## Timing

Set one **standard page time** (for example 12 s). Each page has a **multiplier** (×0.25 to ×5), so a ×2 page shows for 24 s and a ×0.5 page for 6 s. The sidebar shows how long the full loop takes.

## Widgets

Text · Clock · Date · Venue info · **Weather & safety** · Wi-Fi card (join QR code; open or hidden network, optionally hide the password; the QR library is bundled so it works offline) · QR code · Image · Countdown · Schedule list · Ticker · Panel

Text, tickers and QR codes can use venue data that is filled in live:
`{name}` `{address}` `{city}` `{phone}` `{website}` `{wifi}` `{password}` `{date}` `{time}` `{temp}`

## Weather & safety page

| Data | Source | Licence / terms | How it's fetched |
|---|---|---|---|
| Temperature, feels-like, humidity, wind, gusts, conditions, today's max, rain chance, UV forecast | [Open-Meteo](https://open-meteo.com) | CC BY 4.0. Free for non-commercial use (under 10,000 calls a day). **Businesses need an Open-Meteo API key** (Venue & data → Commercial use) | straight from the browser |
| UV now | **Measured:** ARPANSA real-time UV network (nearest of ~13 sensor cities), shown as "indicative only". **Modelled:** Open-Meteo forecast UV for the exact location | ARPANSA: free with disclaimer. Open-Meteo: as above | measured through a data worker; modelled straight from the browser |
| Air quality | **Measured:** NSW air-quality network, nearest station within 60 km (NSW only). **Modelled:** CAMS (Copernicus) via Open-Meteo, anywhere in Australia, ~40 km resolution | NSW: CC BY 3.0 AU. Open-Meteo: as above | measured through a data worker; modelled straight from the browser |

**No worker needed.** Without a data worker, UV and air quality are modelled by Open-Meteo, so a fresh copy of the site works fully with no setup. With a worker (the shared one in `js/config.js`, or a venue's own), the screen uses the measured readings and falls back to the modelled ones if a sensor is offline or the venue is outside NSW. The screen footer always says which source is in use.

Modelled air quality uses the NSW category thresholds for 1-hour averages (PM2.5 25/50/100/300 µg/m³, PM10 50/100/200/600, ozone 6.7/10/15/20 pphm, NO2 8/12/18/24 pphm), so the categories, safety levels and actions behave the same either way.

The page is a full weather scene: a sky that matches the conditions and time of day, a drawn weather icon with the temperature, today's high and low, sun-protection times and gusts, then gauges for UV, wind direction, humidity and air quality. Below those are quick tips, a status (All good / Take care / Caution / Danger) and up to five plain-language actions, covering heat, humidity, wind (elevating work platforms, banners, A-frames), UV, thunderstorms, rain and air quality. Data refreshes every 10 minutes, and the last good reading is kept if a source drops out.

**Why not BoM?** BoM's free feeds may only be used personally or within your own organisation, and passing BoM data on to others needs a paid BoM Registered User licence. BoM has also stopped publishing its ACCESS forecast model as open data. The page says to check BoM warnings during thunderstorms.

The advice is general guidance. Always follow official BoM warnings, emergency services and your site's own safety procedures.

### Safety levels (editable)

Screen maker → **Safety levels**. Temperature and UV each have a list of levels, and you can add as many as you like. Each level has:

- a trigger: temperature *at or above* (heat) or *at or below* (cold), or UV *at or above*
- a name (e.g. "Very hot") and a severity: **Info** (tips only), **Take care**, **Caution** or **Danger**, which sets the page's status colour
- the action shown on screen (optional) and its tips, one per line

The highest level reached is used. Temperature can compare against feels-like or air temperature. **Reset to defaults** puts them back.

On tall (portrait) screens it stacks into one column, and text grows to fill the screen.

### Countdown take-over

A countdown can **take over the screen**: set *Take over the screen this many minutes before zero*. From then until *this many minutes after zero*, the screen shows that page and holds it there, then carries on with the loop. It respects the page's schedule and *Show this page*.

Both the Countdown and the CW last entry countdown also have *During the take-over show it as*: **Full screen** (the default, described above), **Picture-in-picture** (the pages keep cycling and the countdown sits in a box in the bottom-right corner) or **Ticker** (a scrolling strip along the bottom edge).

## Rain radar

The **Rain radar** widget and page show the last ~2 hours of rain radar as a loop over an OpenStreetMap base map, centred on the venue with a marker.

- Source: [RainViewer](https://www.rainviewer.com/api.html). Its free service is for **personal and educational use only**, zooms to level 7 at most (about city level) and allows about 100 requests a minute per screen, which is why the loop defaults to 6 frames. It's credited on screen.
- **BoM radar (sharper, own worker only)**: set *Radar source* to **BoM (own worker)**, the radar number (e.g. `71` = Sydney, Terrey Hills; find others at bom.gov.au/australia/radar) and the range (64, 128, 256 or 512 km). Your data worker fetches BoM's radar loop and map layers from BoM's anonymous FTP. BoM's free products are for personal or in-house use and not for commercial use, so the worker only serves them to setups carrying its **BoM radar key**: add a `BOM_RADAR_KEY` repository secret (any passphrase), re-run *Deploy data worker*, then enter the same key in the radar settings.
- **BoM map (experimental)**: set *Radar source* to **BoM map (experimental)** for the zoomable, sharper radar behind BoM's own site and app, over an OpenStreetMap base, centred on the venue (or the radar's latitude/longitude) with a pin and legend. Pick the zoom in the widget settings (3 = most of Australia, 16 = street); the mouse wheel or touch also zooms and dragging pans. No on-screen buttons. The worker lists the frames (same **BoM radar key**); the screen loads the tiles straight from BoM. This isn't a published BoM feed and BoM can change or block it at any time; it follows the same personal / in-house use limit. The FTP source above stays as the fallback.
- **BoM zoom in** (FTP source): scales the BoM image around its centre, 1 to 4 times.
- RainViewer has no paid plan for this any more. Businesses wanting radar can run a RainViewer-compatible server such as LibreWXR and point the radar add-on at it (`addonSettings.radar.metaUrl`).

## Sydney Trains departures

The **Train departures** widget and page show the next trains from a station, like a station departure board: line badge in its line colour, destination, platform, live minutes until departure, how late a train is, and "timetabled" when there's no live tracking. Settings:

- **Station**: a name (e.g. `Redfern`) or a Transport for NSW stop ID. The name is looked up once with TfNSW's stop finder
- **Only these lines** (e.g. `T4, T8`) and **only these platforms**, for one direction or one side of a station
- **Rows**: *Every train* (default: a time-ordered list where a train that's next on the same route is shown as "then" on the earlier row instead of twice), *Exact route* (one row per route) or *Line and direction* (one row per line each way)
- **Rows on screen at once** (default 7) sets the text size. If there are more trains, the list **scrolls upwards at a constant speed in a seamless loop**, with a one-row gap after the last train before the list comes round again. Set the speed (seconds per row), or turn scrolling off. **Once the last train is on screen, wait N seconds** keeps the page up past its normal time until the list has scrolled far enough to show the last train, stops there for N seconds, then moves to the next screen (0 = off, the page just uses its normal time). Give the page a time multiplier long enough for a full loop
- **Show the following train**: "then 14 min" is always the next train on the **exact same route**: same line, same stopping pattern, same direction and destination (from TfNSW's route ID)
- **Travel time to the station**: set the minutes, or tick *estimate the walk* to work it out from the venue's location (street distance at walking pace). Each train then shows **Leave now** or **Leave in X min**, and trains you can't get to in time are hidden (untick *Hide trains you can't get to* to show them greyed out as "Too late to catch")
- **Show trains up to N minutes ahead** (default 120; 0 = as many as possible). The board asks TfNSW for up to 150 departures (its default is 40, about an hour at a busy station)
- **Include Sydney Metro**, refresh interval (minimum 45 seconds)

Data comes from the Transport for NSW Trip Planner API (open data, CC BY 4.0). That API doesn't allow browser requests and its key must be kept private, so departures go through the data worker, which adds the key:

1. Register at [opendata.transport.nsw.gov.au](https://opendata.transport.nsw.gov.au), create an application and add the *Trip Planner APIs* to get a free API key.
2. `cd proxy && npx wrangler secret put TFNSW_API_KEY` and paste the key. It's stored in Cloudflare and never reaches browsers.

The board fetches only while it's on screen, at most once a minute per station, and the worker caches departures for 30 seconds and station lookups for a day. The countdowns tick down on screen between fetches. A screen showing the train page a fifth of the time uses about 300 requests a day.

## Scheduling pages

Each page can be set to show **only at certain times**: page settings → *When to show*. Pick days (none ticked = every day), a from/until time (overnight slots like 22:00–02:00 work), and an optional start and end date. Times use the venue's time zone. Pages outside their time are skipped, and if nothing is scheduled the screen says so and checks again every 30 seconds.

Pages can also be hidden by the weather: page settings → *Weather rules* → *Only in certain weather*. Choose *all* or *any* of: raining now, chance of rain today, chance of rain in the next 3 hours, temperature at or above / at or below, UV index, and wind. Blank rules are ignored. By default it reads the same Open-Meteo feed as the weather page (refreshed every 10 minutes). Set *Weather from* to *Our weather station* to use a Weather Underground personal weather station instead (enter its station ID, and an API key unless the data worker has `PWS_API_KEY`; leave both blank to reuse the station already entered on another page or widget in the same setup); it is read through the worker every 2 minutes and the rain-chance rules are ignored, because a station only reports now. If there's no weather data yet, the page shows rather than disappearing. Combines with the schedule: both must allow the page.

**Weather from a station:** the Weather & safety widget has a *Weather from* setting: *Forecast* (default) or *Weather station*. With a station it shows the station's readings on the same page, with every warning, tip and safety action, and *Fill in what the station doesn't measure* supplies the rest (UV, rain chance, highs and lows, air quality, warnings) from the forecast. Enter the station ID (and an API key unless the data worker has `PWS_API_KEY`) once; other station widgets and page rules in the setup reuse it.

**Weather background:** page settings → *Weather background* colours the page by a weather value you choose (temperature, wind, humidity, UV or chance of rain) as a gradient, e.g. blue when cold through to red when hot. Pick the public forecast or a weather station as the source, and optionally set the values the lowest and highest colours sit at. The Weather & safety widget also has a *Temperature gradient* background option.

## The shared data worker

One small Cloudflare Worker (`proxy/worker.js`) serves data that browsers can't fetch directly: every venue's **measured** UV and air quality, train departures, the optional BoM radar, and the Carriageworks What's On feed. It's optional: without it, UV and air quality come from Open-Meteo's models. Weather and the default RainViewer radar never use it.

- It only serves these routes, and any other address gets a 404: ARPANSA UV (`/uv`), the NSW air-quality API (`/aq/…`), two Transport for NSW endpoints (`/tfnsw/departure_mon` and `/tfnsw/stop_finder`, with the key added), BoM radar (`/bom/radar/…`, only when `BOM_RADAR_KEY` is set and requests carry it), Carriageworks What's On as JSON (`/cw/events`, read from carriageworks.com.au and cached for 30 minutes), `/govee/sensors` (Govee thermometer and hygrometer readings, only when `GOVEE_API_KEY` is set, cached for 2 minutes), `/pws/current` (latest reading from a Weather Underground personal weather station, only when a key is sent or `PWS_API_KEY` is set, cached for 2 minutes), and `/status`.
- **Daily limit**: `DAILY_LIMIT` (default **5,000**). After that it answers "limit reached" until midnight UTC. Only requests that go on to the source count; answers served from the worker's own cache are free, so the real number of screens it can serve is higher than the figures below. `/status` shows today's count. `/status` shows today's count.
- `ALLOWED_ORIGINS` stops other websites using it. Responses are cached for 5 minutes, and an optional rate limit allows 60 requests a minute per screen.

**Requests per screen**: about 2 every 10 minutes (UV + air quality), so **~290 a day** for a screen running 24 hours, whatever pages it shows. Pages that use train departures, BoM radar or the Carriageworks events add to that while they're on screen. The 5,000 a day limit covers about **17 screens** running all day (more if screens are switched off overnight). An open screen maker adds the same while it's open. Raise `DAILY_LIMIT` in `proxy/wrangler.toml` if you need more; Cloudflare's free plan allows 100,000.

### Deploy it (once, by the site owner)

**Automatic (GitHub Action):** in this repo, open Settings → Secrets and variables → Actions and add:

| Secret | Where to get it |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → My Profile → API Tokens → Create Token → *Edit Cloudflare Workers* template |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard → Workers & Pages → Account ID |
| `TFNSW_API_KEY` | Transport for NSW Open Data Hub (for train departures) |
| `PWS_API_KEY` | Optional (a screen can also send its own key from the widget settings). Weather Underground / The Weather Company personal-weather-station API key, for the `/pws/current` route used by the CW Weather station add-on |
| `GOVEE_API_KEY` | Optional (a screen can also send its own key from the widget settings). Govee Developer API key (Govee Home app → Profile → Settings → Apply for API Key), for the `/govee/sensors` route used by the CW Govee sensors add-on |
| `BOM_RADAR_KEY` | Optional. Any passphrase; switches on the BoM radar sources (see Rain radar above) |

Then go to the Actions tab → **Deploy data worker** → **Run workflow**. It creates the request counter, uploads the TfNSW key as a worker secret, deploys, and writes the worker's address into `js/config.js` for you. After that it redeploys automatically whenever `proxy/` changes.

**By hand:**

```sh
cd proxy
npx wrangler login
npx wrangler kv namespace create COUNTER     # paste the id into wrangler.toml and uncomment that block
npx wrangler secret put TFNSW_API_KEY
npx wrangler deploy
```

Then put the worker's address in `js/config.js` (`sharedProxy`) and commit. A venue can use its own worker instead: deploy the same folder to their account, or run `node proxy/server.mjs` on a home server, and paste its address under **Venue & data → Your own data worker**.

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
addons/weather.js      built-in Weather & safety (Open-Meteo, ARPANSA UV, NSW air quality)
addons/radar.js        built-in Rain radar (RainViewer)
addons/trains.js       built-in Sydney Trains departures (Transport for NSW)
js/config.js           site settings (shared data worker address)
addons/example-rotator.js   example add-on to copy
css/app.css
proxy/                 shared data worker (Cloudflare Worker, or Node for self-hosting)
```
