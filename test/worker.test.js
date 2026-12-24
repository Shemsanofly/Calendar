// Runs the real thing on Cloudflare's own local engine, with a throwaway store.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const port = 20000 + Math.floor(Math.random() * 20000), dir = mkdtempSync(join(tmpdir(), 'villa-'));
let server;
before(async () => {
  server = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', port, '--inspector-port', '0', '--persist-to', dir,
    '--var', 'MAIN_DOMAIN:example.test', '--var', 'MAIN_PASSWORD:main-password-1'], { detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  await new Promise((ready, fail) => {
    let log = '';
    const read = d => { log += d; if (log.includes('Ready on')) ready(); };
    server.stdout.on('data', read);
    server.stderr.on('data', read);
    server.on('exit', () => fail(new Error(log)));
    setTimeout(() => fail(new Error('Too slow to start: ' + log)), 40_000).unref();
  });
}, { timeout: 45_000 });
after(() => {
  try { process.kill(-server.pid); } catch { /* Already stopped. */ }
  rmSync(dir, { recursive: true, force: true });
});

function ask(host, path, { json, headers = {}, method = json ? 'POST' : 'GET' } = {}) {
  const body = json && JSON.stringify(json);
  return new Promise((done, fail) => {
    const r = http.request({ host: '127.0.0.1', port, path, method, headers: { Host: host, ...(body && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }), ...headers } }, res => {
      let text = '';
      res.on('data', d => { text += d; }).on('end', () => done({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }));
    });
    r.on('error', fail).end(body);
  });
}
async function login(host, password) {
  const r = await ask(host, '/admin/api/login', { json: { password } });
  assert.equal(r.status, 200, r.text);
  return { Cookie: r.headers['set-cookie'][0].split(';')[0] };
}

test('from an empty system to a booking', async () => {
  const villa = 'bahari.example.test';
  const main = await login('example.test', 'main-password-1');
  const made = await ask('example.test', '/admin/api/villa', { headers: main, json: { name: 'Bahari </script><b> & "Villas"', slug: 'bahari', phone: '255712345678', password: 'karibu-sana' } });
  assert.equal(made.status, 200, made.text);
  const owner = await login(villa, 'karibu-sana');
  for (const [name, price] of [['Garden room', 60], ['Sea view', 120]]) await ask(villa, '/admin/api/room', { headers: owner, json: { name, price } });

  const page = await ask(villa, '/');
  assert.equal(page.status, 200);
  assert.match(page.text, /<title>Bahari &lt;\/script&gt;&lt;b&gt; &amp; /);
  assert.match(page.text, /<h1 data-fill="title">Bahari &lt;\/script&gt;/);
  assert.match(page.text, /href="https:\/\/wa\.me\/255712345678"/);
  assert.equal(page.text.replace(/="[^"]*"/g, '').includes('<b>'), false, 'the name must stay text');
  assert.equal(page.headers['set-cookie'], undefined);
  const state = JSON.parse(/id="state">(.*?)<\/script>/s.exec(page.text)[1]);
  assert.deepEqual(state.rooms.map(r => r.name), ['Garden room', 'Sea view']);

  // Guests must never learn that there is an owner page.
  let all = page.text;
  for (const [, src] of page.text.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    const file = await ask(villa, src);
    assert.equal(file.status, 200, src);
    if (!src.endsWith('.css')) all += file.text;
  }
  for (const word of ['admin', 'owner', 'log in', 'login', 'password']) assert.equal(all.toLowerCase().includes(word), false, `“${word}” reaches guests`);

  // Eight guests at the same moment: one gets the dates.
  const day = n => new Date(Date.parse(state.today) + n * 864e5).toISOString().slice(0, 10);
  const answers = await Promise.all([...Array(8).keys()].map(i => ask(villa, '/api/hold', { json: { room: 2, in: day(4), out: day(7), name: `Guest ${i}` } })));
  assert.deepEqual(answers.map(r => r.status).sort(), [201, 409, 409, 409, 409, 409, 409, 409]);
  assert.equal((await ask(villa, '/api/state')).json().busy.length, 1);
  assert.match((await ask(villa, '/admin', { headers: owner })).text, /"guest":"Guest \d"/);

  const backup = await ask('example.test', '/admin/backup', { headers: main });
  assert.match(backup.headers['content-disposition'], /attachment; filename="villas-/);
  assert.equal(backup.json().bookings.length, 1);
});
test('logins travel safely', async () => {
  const r = await ask('example.test', '/admin/api/login', { json: { password: 'main-password-1' } });
  assert.match(r.headers['set-cookie'][0], /^villa=[0-9a-f]{64}; Path=\/admin; Max-Age=2592000; HttpOnly; SameSite=Lax/);
  assert.equal((await ask('example.test', '/admin/api/login', { json: { password: 'main-password-1' }, headers: { Origin: 'http://evil.test' } })).status, 403);
  assert.equal((await ask('example.test', '/admin/api/login', { json: { password: 'main-password-1' }, headers: { 'Content-Type': 'text/plain' } })).status, 403);
  assert.equal((await ask('example.test', '/admin/api/login', { json: { password: 'x'.repeat(20_000) } })).status, 413);
});
test('plain http moves to https', async () => {
  // Called directly, because Wrangler's local proxy rewrites this header.
  const code = readFileSync('src/worker.js', 'utf8').replace(/^export \{ Store \}.*$/m, '');
  const { default: worker } = await import('data:text/javascript,' + encodeURIComponent(code));
  const r = await worker.fetch(new Request('http://bahari.co.tz/admin?x=1'), {});
  assert.deepEqual([r.status, r.headers.get('Location')], [301, 'https://bahari.co.tz/admin?x=1']);
});
test('private files and unknown addresses stay closed', async () => {
  for (const path of ['/guest.html', '/owner.html', '/src/app.js', '/wrangler.jsonc', '/.dev.vars', '/_headers', '/assets/', '/nobody']) assert.equal((await ask('example.test', path)).status, 404, path);
  assert.equal((await ask('nobody.example.test', '/')).status, 404);
  assert.equal((await ask('example.test', '/', { method: 'DELETE' })).status, 405);
});
