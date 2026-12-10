// Same proxy as worker.js, for running on your own machine or home server
// (Node 18+, no dependencies):   node proxy/server.mjs        (port 8787)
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
    const key = req.method + url + (body ? body.toString() : '');
    const hit = memo.get(key);
    let status, headers, data;
    if (hit && Date.now() - hit.at < 300000) ({ status, headers, data } = hit);
    else {
      const r = await handle(new Request(url, { method: req.method, body: req.method === 'POST' ? body : undefined }), null);
      status = r.status; headers = Object.fromEntries(r.headers); data = Buffer.from(await r.arrayBuffer());
      if (status === 200 && req.method !== 'OPTIONS') memo.set(key, { at: Date.now(), status, headers, data });
    }
    res.writeHead(status, headers); res.end(data);
  } catch (e) {
    res.writeHead(502, { 'Access-Control-Allow-Origin': '*' }); res.end(String(e));
  }
}).listen(PORT, () => console.log('Venue Scroller proxy on :' + PORT));
