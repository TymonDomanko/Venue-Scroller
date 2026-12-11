// Same worker as worker.js, for running on your own machine or home server
// (Node 18+, no dependencies):   node proxy/server.mjs        (port 8787)
// Optional: DAILY_LIMIT=20000 ALLOWED_ORIGINS=https://yourname.github.io TFNSW_API_KEY=... node proxy/server.mjs
// Docker: docker run -d --restart unless-stopped -p 8787:8787 \
//           -v "$PWD/proxy:/app" node:20-alpine node /app/server.mjs
import http from 'node:http';
import { handle } from './worker.js';
import net from 'node:net';

// raw TCP for the BoM radar FTP client (Workers use cloudflare:sockets instead)
function tcp(host, port) {
  return new Promise((res, rej) => {
    const sock = net.connect({ host, port }), queue = [], waiting = [];
    let ended = false;
    sock.on('data', d => { const w = waiting.shift(); if (w) w(new Uint8Array(d)); else queue.push(new Uint8Array(d)); });
    sock.on('end', () => { ended = true; while (waiting.length) waiting.shift()(null); });
    sock.on('error', e => { ended = true; while (waiting.length) waiting.shift()(null); });
    sock.once('connect', () => res({
      read: () => queue.length ? Promise.resolve(queue.shift()) : ended ? Promise.resolve(null) : new Promise(r => waiting.push(r)),
      write: b => new Promise(r => sock.write(b, r)),
      close: () => sock.destroy()
    }));
    sock.once('error', rej);
  });
}

const memo = new Map(); // tiny 5-minute cache, trimmed so radar images can't pile up
const MEMO_MAX = 200;
function remember(key, v) {
  const cutoff = Date.now() - 300000;
  for (const [k, e] of memo) if (e.at < cutoff) memo.delete(k);
  while (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(key, v);
}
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
    if (!noCache && hit && Date.now() - hit.at < (req.url.startsWith('/tfnsw/departure_mon') || req.url.startsWith('/bom/radar/frames') ? 30000 : 300000)) ({ status, headers, data } = hit);
    else {
      const reqHeaders = {}; if (req.headers.origin) reqHeaders.Origin = req.headers.origin;
      const env = { DAILY_LIMIT: process.env.DAILY_LIMIT, ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS, TFNSW_API_KEY: process.env.TFNSW_API_KEY, BOM_RADAR_KEY: process.env.BOM_RADAR_KEY, __tcp: tcp, __ftpHost: process.env.FTP_TEST_HOST, __ftpPort: process.env.FTP_TEST_PORT };
      const r = await handle(new Request(url, { method: req.method, headers: reqHeaders, body: req.method === 'POST' ? body : undefined }), env, null);
      status = r.status; headers = Object.fromEntries(r.headers); data = Buffer.from(await r.arrayBuffer());
      if (status === 200 && req.method !== 'OPTIONS' && !noCache) remember(key, { at: Date.now(), status, headers, data });
    }
    res.writeHead(status, headers); res.end(data);
  } catch (e) {
    res.writeHead(502, { 'Access-Control-Allow-Origin': '*' }); res.end(String(e));
  }
}).listen(PORT, () => console.log('Venue Scroller proxy on :' + PORT));
