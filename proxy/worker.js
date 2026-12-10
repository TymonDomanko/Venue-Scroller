// Venue Scroller shared data worker (Cloudflare Workers).
//
// Forwards ONLY these public, openly licensed feeds and adds the headers browsers need:
//   /uv        -> ARPANSA real-time UV            https://uvdata.arpansa.gov.au/xml/uvvalues.xml
//   /aq/...    -> NSW air-quality data API        https://data.airquality.nsw.gov.au/api/Data/...
//   /tfnsw/departure_mon, /tfnsw/stop_finder
//              -> Transport for NSW Trip Planner API (needs the TFNSW_API_KEY secret)
//   /status    -> today's request count and limit (JSON)
// Weather (Open-Meteo) and radar (RainViewer) are read by browsers directly and never pass through here.
//
// Limits, all optional, set in the worker's Settings → Variables:
//   DAILY_LIMIT      requests per day (UTC) before it answers 429 until midnight UTC. Default 5000.
//   ALLOWED_ORIGINS  comma list of sites allowed to use it, e.g. https://tymondomanko.github.io
//                    Empty = any site. (Stops other websites using your worker; it can't stop scripts.)
// Secrets, optional:
//   TFNSW_API_KEY    Transport for NSW Open Data key, for train departures. Set with:
//                    npx wrangler secret put TFNSW_API_KEY      (it never reaches browsers)
// Bindings, optional (see README):
//   COUNTER          a KV namespace. Without it the daily limit is counted per worker instance only.
//   RATE_LIMITER     a rate-limit binding (e.g. 60 requests per minute per IP).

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

export async function handle(request, env = {}, ctx = null) {
  const origin = request.headers.get('Origin') || '';
  const c = cors(origin, env);
  if (request.method === 'OPTIONS') return new Response(null, { headers: c.headers });
  if (!c.ok) return json({ error: 'This data worker is not open to this site.' }, 403, c.headers);

  const limit = +env.DAILY_LIMIT || 5000;
  const u = new URL(request.url);
  if (u.pathname === '/status') {
    const used = env.COUNTER ? Math.max(+(await env.COUNTER.get('day:' + today())) || 0, local.count) : local.count;
    return json({ day: today(), used, limit, remaining: Math.max(0, limit - used), resetsAt: today() + 'T24:00:00Z' }, 200, c.headers);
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
