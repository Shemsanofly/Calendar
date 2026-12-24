import { App } from './app.js';
import { fillPage } from './pages.js';

const SAFE = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};
const RULES = "default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'";
const MAX_LENGTH = 10_000;

/** No database is connected yet, so nothing can work. */
export class NotSetUp extends Error {}

/** Answers every request except the files in public/. `open` connects to the database, once per running copy. */
export function makeHandler(open, env) {
  let ready;
  const app = () => (ready ??= (async () => new App(await open(), env))().catch(e => { ready = undefined; throw e; }));

  return async request => {
    const url = new URL(request.url), host = request.headers.get('Host') ?? url.host;
    if (!['GET', 'HEAD', 'POST'].includes(request.method)) return new Response('Not allowed', { status: 405, headers: SAFE });

    let body;
    if (request.method === 'POST') {
      // Another website can't send these, so it can't act with an owner's login.
      if (!request.headers.get('Content-Type')?.startsWith('application/json') || !sameSite(request.headers.get('Origin'), host)) {
        return json({ error: 'Please reload the page and try again.' }, 403);
      }
      const text = Number(request.headers.get('Content-Length')) > MAX_LENGTH ? null : await request.text();
      if (text === null || text.length > MAX_LENGTH) return json({ error: 'That is too long.' }, 413);
      try { body = JSON.parse(text); } catch { /* The app says what is missing. */ }
    }

    let r;
    try {
      r = await (await app()).visit({
        method: request.method === 'POST' ? 'POST' : 'GET', host, path: url.pathname, body,
        cookie: /(?:^|;\s*)villa=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('Cookie') ?? '')?.[1],
        ip: request.headers.get('X-Real-IP') ?? '', // Set by Vercel. Visitors can't fake it.
      });
    } catch (e) {
      console.error(e);
      const [title, text] = e instanceof NotSetUp
        ? ['Almost ready', 'This site has no database yet. In Vercel, open Storage, connect a Turso database, then redeploy.']
        : ['Something went wrong', 'Please try again in a minute.'];
      if (request.method === 'POST' || url.pathname.includes('/api/')) return json({ error: `${title}. ${text}` }, 500);
      r = { status: 500, page: 'message', title, fill: { heading: title, text }, base: '' };
    }

    if (r.json) return json(r.json, r.status, r.session === undefined ? {} : { 'Set-Cookie': loginCookie(r, request, url) });
    if (r.download) return json(r.download.data, 200, { 'Content-Disposition': `attachment; filename="${r.download.name}"` });
    return new Response(fillPage(r.page, { ...r.fill, title: r.title, base: r.base }, r.state), {
      status: r.status,
      headers: { ...SAFE, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': RULES + (r.page === 'guest' ? '' : "; frame-ancestors 'none'") },
    });
  };
}

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { ...SAFE, ...headers } });

function sameSite(origin, host) {
  if (!origin) return true;
  try { return new URL(origin).host === host.toLowerCase(); } catch { return false; }
}

function loginCookie({ session, base }, request, url) {
  const secure = (request.headers.get('X-Forwarded-Proto') ?? url.protocol).startsWith('https');
  return `villa=${session}; Path=${base}/admin; Max-Age=${session ? 30 * 86400 : 0}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
