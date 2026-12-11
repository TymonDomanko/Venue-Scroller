// Venue Scroller shared data worker (Cloudflare Workers).
//
// Forwards ONLY these public, openly licensed feeds and adds the headers browsers need:
//   /uv        -> ARPANSA real-time UV            https://uvdata.arpansa.gov.au/xml/uvvalues.xml
//   /aq/...    -> NSW air-quality data API        https://data.airquality.nsw.gov.au/api/Data/...
//   /tfnsw/departure_mon, /tfnsw/stop_finder
//              -> Transport for NSW Trip Planner API (needs the TFNSW_API_KEY secret)
//   /bom/radar/frames?id=IDR713&k=…   latest BoM radar frame names (JSON)
//   /bom/radar/img/<file>.png?k=…     a BoM radar frame or background layer (PNG)
//              -> BoM anonymous FTP. Switched on only when the BOM_RADAR_KEY secret is set, and
//                 every request must carry that key: BoM's free radar is for personal or in-house
//                 use, so this keeps it to your own venues. Fetched over FTP (raw TCP sockets).
//   /cw/events -> Carriageworks What's On (events + session times) as JSON, read from carriageworks.com.au
//                 and cached for 30 minutes (the site itself doesn't allow browser reads)
//   /cw/crew?k=…  -> today's back-of-house shifts from Deputy (short first names), cached for 5 minutes.
//                 Needs the DEPUTY_TOKEN secret and DEPUTY_HOST variable; if CREW_KEY is set, requests must carry it.
//   /status    -> today's request count and limit (JSON)
// Weather (Open-Meteo) and radar (RainViewer) are read by browsers directly and never pass through here.
//
// Limits, all optional, set in the worker's Settings → Variables:
//   DAILY_LIMIT      requests per day (UTC) before it answers 429 until midnight UTC. Default 5000.
//   ALLOWED_ORIGINS  comma list of sites allowed to use it, e.g. https://tymondomanko.github.io
//                    Empty = any site. (Stops other websites using your worker; it can't stop scripts.)
// Secrets, optional:
//   BOM_RADAR_KEY    any passphrase; switches on BoM radar for venues that enter the same key
//   DEPUTY_TOKEN     Deputy permanent token (read-only user), for /cw/crew. It never reaches browsers
//   CREW_KEY         optional passphrase: /cw/crew answers only requests that carry it as k=…
//   TFNSW_API_KEY    Transport for NSW Open Data key, for train departures. Set with:
//                    npx wrangler secret put TFNSW_API_KEY      (it never reaches browsers)
// Bindings, optional (see README):
//   COUNTER          a KV namespace. Without it the daily limit is counted per worker instance only.
//   RATE_LIMITER     a rate-limit binding (e.g. 60 requests per minute per IP).

import { loadEvents } from './cw-events.js';
import { loadCrew } from './cw-crew.js';

const ROUTES = [
  ['/uv', 'https://uvdata.arpansa.gov.au/xml/uvvalues.xml', 'exact'],
  ['/aq/', 'https://data.airquality.nsw.gov.au/api/Data/', 'prefix'],
  ['/tfnsw/departure_mon', 'https://api.transport.nsw.gov.au/v1/tp/departure_mon', 'tfnsw'],
  ['/tfnsw/stop_finder', 'https://api.transport.nsw.gov.au/v1/tp/stop_finder', 'tfnsw']
];
const CACHE_FOR = { tfnsw_departure_mon: 30, tfnsw_stop_finder: 86400 };
const CACHE_SECONDS = 300;
const FLUSH_EVERY = 25;            // write the shared counter to KV every N requests per instance

let local = { day: '', count: 0, unflushed: 0, known: 0 };

const today = () => new Date().toISOString().slice(0, 10);
function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = !allowed.length || allowed.includes(origin);
  return { ok, headers: { 'Access-Control-Allow-Origin': ok ? (allowed.length ? origin : '*') : 'null', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' } };
}
const json = (o, status, h) => new Response(JSON.stringify(o), { status: status || 200, headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Approximate shared daily counter: each instance counts locally and adds its count to KV in batches.
async function countRequest(env, ctx) {
  const d = today();
  if (local.day !== d) local = { day: d, count: 0, unflushed: 0, known: 0 };
  local.count++; local.unflushed++;
  if (env.COUNTER && local.unflushed >= FLUSH_EVERY) {
    const n = local.unflushed; local.unflushed = 0;
    const p = (async () => {
      const cur = +(await env.COUNTER.get('day:' + d)) || 0;
      local.known = cur + n;
      await env.COUNTER.put('day:' + d, String(local.known), { expirationTtl: 3 * 86400 });
    })();
    if (ctx) ctx.waitUntil(p); else await p;
  }
  return env.COUNTER ? Math.max(local.known + local.unflushed, local.count) : local.count;
}


// ---------------- BoM radar over FTP ----------------
const enc = new TextEncoder();
async function tcpOpen(env, hostname, port) {
  if (env.__tcp) return env.__tcp(hostname, port);           // Node (server.mjs)
  const { connect } = await import('cloudflare:sockets');    // Cloudflare Workers
  const sock = connect({ hostname, port });
  const r = sock.readable.getReader(), w = sock.writable.getWriter();
  return { read: async () => { const x = await r.read(); return x.done ? null : x.value; }, write: b => w.write(b), close: () => { try { sock.close(); } catch (e) {} } };
}
class FtpControl {
  constructor(c) { this.c = c; this.buf = ''; this.dec = new TextDecoder(); }
  async reply() {
    for (;;) {
      const lines = this.buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        const m = /^(\d{3}) /.exec(lines[i]);
        if (m) { const text = lines.slice(0, i + 1).join('\n'); this.buf = lines.slice(i + 1).join('\r\n'); return { code: +m[1], text }; }
      }
      const ch = await this.c.read();
      if (!ch) throw new Error('FTP connection closed');
      this.buf += this.dec.decode(ch, { stream: true });
    }
  }
  async cmd(line) { await this.c.write(enc.encode(line + '\r\n')); return this.reply(); }
}
async function ftp(env, verb, path) {
  const c = await tcpOpen(env, env.__ftpHost || 'ftp.bom.gov.au', +env.__ftpPort || 21), ctl = new FtpControl(c);
  const want = (r, ...codes) => { if (!codes.includes(r.code)) throw new Error('FTP ' + r.text.split('\n').pop()); return r; };
  try {
    want(await ctl.reply(), 220);
    let r = await ctl.cmd('USER anonymous');
    if (r.code === 331) r = await ctl.cmd('PASS guest@venue-scroller');
    want(r, 230);
    want(await ctl.cmd('TYPE I'), 200);
    const p = want(await ctl.cmd('PASV'), 227);
    const m = /(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/.exec(p.text);
    const data = await tcpOpen(env, m.slice(1, 5).join('.'), +m[5] * 256 + +m[6]);
    try {
      want(await ctl.cmd(verb + ' ' + path), 150, 125);
      const parts = []; let n = 0;
      for (;;) { const ch = await data.read(); if (!ch) break; parts.push(ch); n += ch.length; if (n > 12e6) throw new Error('too large'); }
      want(await ctl.reply(), 226, 250);
      const out = new Uint8Array(n); let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
      return out;
    } finally { data.close(); }
  } finally { ctl.cmd('QUIT').catch(() => {}); setTimeout(() => c.close(), 50); }
}
const RADAR_ID = /^IDR\d{3}$/;
const RADAR_FILE = /^(IDR\d{3})\.(T\.\d{12}|background|topography|catchments|range|locations)\.png$/;
async function bomRadar(u, env, ctx, headers) {
  if (!env.BOM_RADAR_KEY) return json({ error: 'BoM radar isn’t switched on for this worker (no BOM_RADAR_KEY).' }, 403, headers);
  if (u.searchParams.get('k') !== env.BOM_RADAR_KEY) return json({ error: 'Wrong or missing BoM radar key. Enter the same key in the radar settings.' }, 403, headers);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const keyUrl = 'https://bom-radar.cache' + u.pathname + '?id=' + (u.searchParams.get('id') || '');
  if (cache) { const hit = await cache.match(keyUrl); if (hit) { const h = new Headers(hit.headers); for (const [k, v] of Object.entries(headers)) h.set(k, v); return new Response(hit.body, { status: 200, headers: h }); } }
  let res;
  if (u.pathname === '/bom/radar/tileframes') {
    // frame times of BoM's tiled radar layer (the tiles themselves are loaded by the browser)
    const r = await fetch('https://api.bom.gov.au/apikey/v1/mapping/timeseries/wmts/1.0.0/WMTSCapabilities.xml', { headers: { 'User-Agent': 'VenueScroller-data-worker', Accept: 'application/xml' } });
    if (!r.ok) throw new Error('BoM capabilities HTTP ' + r.status);
    const xml = await r.text(), at = xml.indexOf('>atm_surf_air_precip_reflectivity_dbz<');
    if (at < 0) throw new Error('radar layer not found');
    const end = xml.indexOf('</Layer>', at), blk = xml.slice(at, end < 0 ? undefined : end);
    const dim = /<Dimension>[\s\S]*?<\/Dimension>/.exec(blk);
    const times = dim ? [...dim[0].matchAll(/<Value>([^<]+)<\/Value>/g)].flatMap(m => m[1].split(',')).map(t => t.trim().replace(/:\d\dZ$/, 'Z')).filter(t => /^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(t)) : [];
    res = new Response(JSON.stringify({ frames: times.sort().slice(-9) }), { headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' } });
  } else if (u.pathname === '/bom/radar/frames') {
    const id = u.searchParams.get('id') || '';
    if (!RADAR_ID.test(id)) return json({ error: 'Radar ID should look like IDR713' }, 400, headers);
    let names;
    try { names = new TextDecoder().decode(await ftp(env, 'NLST', '/anon/gen/radar/' + id + '.T.*.png')).split(/\r?\n/); }
    catch (e) { names = []; }
    if (!names.some(n => n.includes(id + '.T.'))) names = new TextDecoder().decode(await ftp(env, 'NLST', '/anon/gen/radar/')).split(/\r?\n/);
    const frames = names.map(n => n.trim().split('/').pop()).filter(n => RADAR_FILE.test(n) && n.startsWith(id + '.T.')).sort().slice(-10);
    res = new Response(JSON.stringify({ id, frames }), { headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' } });
  } else {
    const f = u.pathname.slice('/bom/radar/img/'.length), m = RADAR_FILE.exec(f);
    if (!m) return json({ error: 'Not a radar file' }, 400, headers);
    const dir = m[2].startsWith('T.') ? '/anon/gen/radar/' : '/anon/gen/radar_transparencies/';
    const png = await ftp(env, 'RETR', dir + f);
    res = new Response(png, { headers: { ...headers, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=' + (m[2].startsWith('T.') ? 86400 : 604800) } });
  }
  if (cache && ctx) ctx.waitUntil(cache.put(keyUrl, res.clone()));
  return res;
}

export async function handle(request, env = {}, ctx = null) {
  let origin = request.headers.get('Origin') || '';
  // Plain <img> loads (the BoM radar layers) send no Origin header, only a Referer: use that site instead.
  if (!origin && new URL(request.url).pathname.startsWith('/bom/radar/img/')) { try { origin = new URL(request.headers.get('Referer') || '').origin; } catch (e) {} }
  const c = cors(origin, env);
  if (request.method === 'OPTIONS') return new Response(null, { headers: c.headers });
  if (!c.ok) return json({ error: 'This data worker is not open to this site.' }, 403, c.headers);

  const limit = +env.DAILY_LIMIT || 5000;
  const u = new URL(request.url);
  if (u.pathname === '/status') {
    const used = env.COUNTER ? Math.max(+(await env.COUNTER.get('day:' + today())) || 0, local.count) : local.count;
    return json({ day: today(), used, limit, remaining: Math.max(0, limit - used), resetsAt: today() + 'T24:00:00Z' }, 200, c.headers);
  }

  if (u.pathname === '/bom/radar/frames' || u.pathname === '/bom/radar/tileframes' || u.pathname.startsWith('/bom/radar/img/')) {
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, c.headers);
    if (env.RATE_LIMITER) { const { success } = await env.RATE_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' }); if (!success) return json({ error: 'Too many requests from this screen.' }, 429, c.headers); }
    if (await countRequest(env, ctx) > limit) return json({ error: 'The data worker has reached its daily limit.' }, 429, c.headers);
    try { return await bomRadar(u, env, ctx, c.headers); } catch (e) { return json({ error: 'BoM radar: ' + (e.message || e) }, 502, c.headers); }
  }

  if (u.pathname === '/cw/events') {
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, c.headers);
    if (env.RATE_LIMITER) { const { success } = await env.RATE_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' }); if (!success) return json({ error: 'Too many requests from this screen.' }, 429, c.headers); }
    if (await countRequest(env, ctx) > limit) return json({ error: 'The data worker has reached its daily limit.' }, 429, c.headers);
    const cache = typeof caches !== 'undefined' ? caches.default : null, key = 'https://cw-events.cache/v2';
    if (cache) { const hit = await cache.match(key); if (hit) { const h = new Headers(hit.headers); for (const [k, v] of Object.entries(c.headers)) h.set(k, v); return new Response(hit.body, { status: 200, headers: h }); } }
    try {
      const res = new Response(JSON.stringify(await loadEvents(fetch)), { headers: { ...c.headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1800' } });
      if (cache && ctx) ctx.waitUntil(cache.put(key, res.clone()));
      return res;
    } catch (e) { return json({ error: 'Carriageworks events: ' + (e.message || e) }, 502, c.headers); }
  }

  if (u.pathname === '/cw/crew') {
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, c.headers);
    if (env.CREW_KEY && u.searchParams.get('k') !== env.CREW_KEY) return json({ error: 'The crew list needs the right key.' }, 403, c.headers);
    if (env.RATE_LIMITER) { const { success } = await env.RATE_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' }); if (!success) return json({ error: 'Too many requests from this screen.' }, 429, c.headers); }
    if (await countRequest(env, ctx) > limit) return json({ error: 'The data worker has reached its daily limit.' }, 429, c.headers);
    const cache = typeof caches !== 'undefined' ? caches.default : null, key = 'https://cw-crew.cache/v1/' + today() + '/' + (await sha(String(env.DEPUTY_HOST) + (env.CREW_KEY || '')));
    if (cache) { const hit = await cache.match(key); if (hit) { const h = new Headers(hit.headers); for (const [k, v] of Object.entries(c.headers)) h.set(k, v); return new Response(hit.body, { status: 200, headers: h }); } }
    try {
      const res = new Response(JSON.stringify(await loadCrew(fetch, env)), { headers: { ...c.headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
      if (cache && ctx) ctx.waitUntil(cache.put(key, res.clone()));
      return res;
    } catch (e) { return json({ error: 'Deputy: ' + (e.message || e) }, e.status || 502, c.headers); }
  }

  let target = null;
  for (const [pre, base, mode] of ROUTES) {
    if (mode === 'tfnsw' && u.pathname === pre) { target = base + u.search; break; }
    if (mode === 'exact' ? u.pathname === pre : mode === 'prefix' && u.pathname.startsWith(pre)) { target = mode === 'exact' ? base : base + u.pathname.slice(pre.length) + u.search; break; }
  }
  if (!target) return json({ error: 'Not found' }, 404, c.headers);
  const isTf = target.startsWith('https://api.transport.nsw.gov.au/');
  if (isTf && !env.TFNSW_API_KEY) return json({ error: 'This data worker has no Transport for NSW key, so train times are unavailable.' }, 503, c.headers);
  const cacheFor = isTf ? CACHE_FOR['tfnsw_' + u.pathname.split('/').pop()] || 30 : CACHE_SECONDS;
  if (request.method !== 'GET' && !(request.method === 'POST' && target.includes('airquality.nsw.gov.au'))) return json({ error: 'Method not allowed' }, 405, c.headers);

  if (env.RATE_LIMITER) {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const { success } = await env.RATE_LIMITER.limit({ key: ip });
    if (!success) return json({ error: 'Too many requests from this screen. Try again in a minute.' }, 429, { ...c.headers, 'Retry-After': '60' });
  }
  const used = await countRequest(env, ctx);
  if (used > limit) return json({ error: 'The shared data worker has reached its daily limit. It resets at midnight UTC (11am in Sydney during daylight saving).' }, 429, { ...c.headers, 'Retry-After': '3600' });

  const body = request.method === 'POST' ? await request.text() : undefined;
  if (body && body.length > 4000) return json({ error: 'Request too large' }, 413, c.headers);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(target + (body ? (target.includes('?') ? '&' : '?') + '__b=' + (await sha(body)) : ''), { method: 'GET' });
  if (cache) { const hit = await cache.match(key); if (hit) { const h = new Headers(hit.headers); for (const [k, v] of Object.entries(c.headers)) h.set(k, v); return new Response(hit.body, { status: hit.status, headers: h }); } }

  const up = { 'Content-Type': 'application/json', 'User-Agent': 'VenueScroller-data-worker', Accept: '*/*' };
  if (isTf) up.Authorization = 'apikey ' + env.TFNSW_API_KEY;
  const r = await fetch(target, { method: request.method, body, headers: up });
  const out = new Response(r.body, { status: r.status, headers: { ...c.headers, 'Content-Type': r.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'public, max-age=' + cacheFor } });
  if (cache && r.ok && ctx) ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

async function sha(s) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export default { fetch: (req, env, ctx) => handle(req, env, ctx) };
