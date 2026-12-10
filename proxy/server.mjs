// Same worker as worker.js, for running on your own machine or home server
// (Node 18+, no dependencies):   node proxy/server.mjs        (port 8787)
// Optional: DAILY_LIMIT=20000 ALLOWED_ORIGINS=https://yourname.github.io TFNSW_API_KEY=... node proxy/server.mjs
// Docker: docker run -d --restart unless-stopped -p 8787:8787 \
//           -v "$PWD/proxy:/app" node:20-alpine node /app/server.mjs
import http from 'node:http';
import { handle } from './worker.js';

const memo = new Map(); // tiny 5-minute cache
const PORT = process.env.PORT || 8787;

http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const url = 'http://localhost' + req.url;
    const key = req.method + url + (body ? body.toString() : '') + (req.headers.origin || '');
    const noCache = req.url.startsWith('/status');
    const hit = memo.get(key);
    let status, headers, data;
    if (!noCache && hit && Date.now() - hit.at < (req.url.startsWith('/tfnsw/departure_mon') ? 30000 : 300000)) ({ status, headers, data } = hit);
    else {
      const reqHeaders = {}; if (req.headers.origin) reqHeaders.Origin = req.headers.origin;
      const env = { DAILY_LIMIT: process.env.DAILY_LIMIT, ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS, TFNSW_API_KEY: process.env.TFNSW_API_KEY };
      const r = await handle(new Request(url, { method: req.method, headers: reqHeaders, body: req.method === 'POST' ? body : undefined }), env, null);
      status = r.status; headers = Object.fromEntries(r.headers); data = Buffer.from(await r.arrayBuffer());
      if (status === 200 && req.method !== 'OPTIONS') memo.set(key, { at: Date.now(), status, headers, data });
    }
    res.writeHead(status, headers); res.end(data);
  } catch (e) {
    res.writeHead(502, { 'Access-Control-Allow-Origin': '*' }); res.end(String(e));
  }
}).listen(PORT, () => console.log('Venue Scroller proxy on :' + PORT));
