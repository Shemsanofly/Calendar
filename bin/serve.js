// Runs the site on your own computer, with its bookings in the file local.db. On Vercel, api/index.js does this job.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createClient } from '@libsql/client';
import { openDb } from '../src/store.js';
import { makeHandler } from '../src/web.js';

const { PORT = 8787, LOCAL_DB = 'local.db' } = process.env;
const env = { MAIN_PASSWORD: 'demo-main-password', ...process.env };
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const answer = makeHandler(() => openDb(createClient({ url: 'file:' + LOCAL_DB })), env);

async function respond(req) {
  const url = new URL(`http://${req.headers.host}${req.url}`);
  if (/^\/assets\/[\w-]+\.\w+$/.test(url.pathname)) {
    const file = await readFile(new URL('../public' + url.pathname, import.meta.url)).catch(() => null);
    if (file) return new Response(file, { headers: { 'Content-Type': TYPES[extname(url.pathname)] ?? 'application/octet-stream' } });
  }
  const headers = new Headers(Object.entries(req.headers).map(([k, v]) => [k, String(v)]));
  headers.set('X-Real-IP', req.socket.remoteAddress);
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : req;
  return answer(new Request(url, { method: req.method, headers, body, duplex: 'half' }));
}

http.createServer(async (req, res) => {
  const r = await respond(req).catch(e => { console.error(e); return new Response('Bad request', { status: 400 }); });
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}).listen(PORT, 'localhost', () => console.log(`Ready on http://localhost:${PORT}`));
