export { Store } from './store.js';

const SAFE = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};
const RULES = "default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Passwords are typed here, so always use the secure address. (Not on your own computer.)
    if (url.protocol === 'http:' && !/(^|\.)(localhost|test)$|^127\./.test(url.hostname)) {
      url.protocol = 'https:';
      return Response.redirect(url.href, 301);
    }
    if (!['GET', 'HEAD', 'POST'].includes(request.method)) return new Response('Not allowed', { status: 405, headers: SAFE });

    let body;
    if (request.method === 'POST') {
      // Another website can't send these, so it can't act with an owner's login.
      const from = request.headers.get('Origin');
      if (!request.headers.get('Content-Type')?.startsWith('application/json') || (from && from !== url.origin)) {
        return json({ error: 'Please reload the page and try again.' }, 403);
      }
      if (Number(request.headers.get('Content-Length') ?? Infinity) > 10_000) return json({ error: 'That is too long.' }, 413);
      body = await request.json().catch(() => undefined);
    }

    let r;
    try {
      const store = env.STORE.get(env.STORE.idFromName('villas'), { locationHint: 'afr' });
      r = await store.visit({
        method: request.method === 'POST' ? 'POST' : 'GET', host: url.host, path: url.pathname, body,
        cookie: /(?:^|;\s*)villa=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('Cookie') ?? '')?.[1],
        ip: request.headers.get('CF-Connecting-IP') ?? '',
      });
    } catch (e) {
      console.error(e);
      if (body !== undefined || url.pathname.includes('/api/')) return json({ error: 'Something went wrong. Please try again in a minute.' }, 500);
      r = { status: 500, page: 'message', title: 'Something went wrong', fill: { title: 'Something went wrong', text: 'Please try again in a minute.' }, base: '' };
    }

    const headers = {};
    if (r.session !== undefined) {
      headers['Set-Cookie'] = `villa=${r.session}; Path=${r.base}/admin; Max-Age=${r.session ? 30 * 86400 : 0}; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`;
    }
    if (r.json) return json(r.json, r.status, headers);
    if (r.download) return json(r.download.data, 200, { 'Content-Disposition': `attachment; filename="${r.download.name}"` });
    return page(r, env, url);
  },
};

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { ...SAFE, ...headers } });

/** Takes public/<page>.html and fills in this villa's details. */
async function page({ status, page: name, title, fill, state, base }, env, url) {
  const file = await env.PAGES.fetch(new URL(`/${name}.html`, url.origin));
  const html = new Response(file.body, {
    status,
    headers: { ...SAFE, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': RULES + (name === 'guest' ? '' : "; frame-ancestors 'none'") },
  });
  return new HTMLRewriter()
    .on('html', { element: e => { e.setAttribute('data-base', base ?? ''); } })
    .on('title', { element: e => { e.setInnerContent(title); } })
    .on('meta[property="og:title"]', { element: e => { e.setAttribute('content', `${title}: free dates and prices`); } })
    .on('[data-fill]', { element: e => { e.setInnerContent(fill?.[e.getAttribute('data-fill')] ?? ''); } })
    .on('a[data-whatsapp]', { element: e => { e.setAttribute('href', `https://wa.me/${fill.phone}`); } })
    .on('script#state', { element: e => { e.setInnerContent(JSON.stringify(state ?? null).replaceAll('<', '\\u003c'), { html: true }); } })
    .transform(html);
}
