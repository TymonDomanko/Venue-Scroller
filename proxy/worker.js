// Venue Scroller data proxy — Cloudflare Worker (free plan is plenty).
// Forwards ONLY these three public feeds and adds CORS headers so the
// signage page can read them from any browser:
//   /bom/...  -> https://api.weather.bom.gov.au/v1/...
//   /uv       -> https://uvdata.arpansa.gov.au/xml/uvvalues.xml
//   /aq/...   -> https://data.airquality.nsw.gov.au/api/Data/...
// Responses are cached for 5 minutes to keep load on the sources low.

const ROUTES = [
  ['/bom/', 'https://api.weather.bom.gov.au/v1/'],
  ['/uv', 'https://uvdata.arpansa.gov.au/xml/uvvalues.xml'],
  ['/aq/', 'https://data.airquality.nsw.gov.au/api/Data/']
];
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

export async function handle(request, ctx) {
  if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
  const u = new URL(request.url);
  let target = null;
  for (const [pre, base] of ROUTES) {
    if (pre === '/uv' ? u.pathname === '/uv' : u.pathname.startsWith(pre)) {
      target = pre === '/uv' ? base : base + u.pathname.slice(pre.length) + u.search;
      break;
    }
  }
  if (!target) return new Response('Not found', { status: 404, headers: CORS });

  const body = request.method === 'POST' ? await request.text() : undefined;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(target + (body ? '#' + (await sha(body)) : ''), { method: 'GET' });
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }

  const r = await fetch(target, {
    method: request.method,
    body,
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (VenueScroller signage)', Accept: '*/*' }
  });
  const out = new Response(r.body, { status: r.status, headers: { ...CORS, 'Content-Type': r.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'public, max-age=300' } });
  if (cache && r.ok && ctx) ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

async function sha(s) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export default { fetch: (req, env, ctx) => handle(req, ctx) };
