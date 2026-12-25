// Runs the real site over HTTP, with a throwaway database.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memoryDb } from './helpers.js';
import http from 'node:http';
import { fillPage } from '../src/pages.js';
import { NotSetUp, makeHandler } from '../src/web.js';

const port = 20000 + Math.floor(Math.random() * 20000), dir = mkdtempSync(join(tmpdir(), 'villa-'));
let server;
before(async () => {
  server = spawn(process.execPath, ['bin/serve.js'], { env: { ...process.env, PORT: port, LOCAL_DB: join(dir, 'villas.db'), MAIN_DOMAIN: 'example.test', MAIN_PASSWORD: 'main-password-1' } });
  await new Promise((ready, fail) => {
    let log = '';
    const read = d => { log += d; if (log.includes('Ready on')) ready(); };
    server.stdout.on('data', read);
    server.stderr.on('data', read);
    server.on('exit', () => fail(new Error(log)));
    setTimeout(() => fail(new Error('Too slow to start: ' + log)), 10_000).unref();
  });
}, { timeout: 12_000 });
after(() => {
  server.kill();
  rmSync(dir, { recursive: true, force: true });
});

function ask(host, path, { json, raw, headers = {}, method = json ? 'POST' : 'GET' } = {}) {
  const body = raw ?? (json && JSON.stringify(json));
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
  assert.match(page.text, /<h1>Bahari &lt;\/script&gt;/);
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
test('a login on a secure address stays on secure addresses', async () => {
  const r = await ask('example.test', '/admin/api/login', { json: { password: 'main-password-1' }, headers: { 'X-Forwarded-Proto': 'https', Origin: 'https://example.test' } });
  assert.match(r.headers['set-cookie'][0], /; Secure$/);
});
test('every page ends with the copyright line', () => {
  const line = `<footer>© ${new Date().getFullYear()} Villa Nights. Designed by MB</footer>`;
  for (const name of ['guest', 'home', 'login', 'main', 'message', 'owner']) assert.equal(fillPage(name, {}, null).split(line).length, 2, name);
});
test('broken requests are refused politely', async () => {
  const send = body => ask('example.test', '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, raw: body });
  for (const body of ['', '{', 'null', '[]']) assert.equal((await send(body)).status, 422, body);
});
test('without a database it says what to do, and recovers by itself after a failed start', async t => {
  t.mock.method(console, 'error', () => {});
  const visit = (handler, path = '/') => handler(new Request('https://villas.vercel.app' + path));
  const empty = makeHandler(async () => { throw new NotSetUp('x'); }, {});
  const page = await visit(empty);
  assert.equal(page.status, 500);
  assert.match(await page.text(), /connect a Turso database/);
  assert.match((await (await visit(empty, '/api/state')).json()).error, /connect a Turso database/);

  let tries = 0;
  const shaky = makeHandler(async () => { if (++tries === 1) throw new Error('secret detail'); return memoryDb(); }, {});
  assert.equal((await (await visit(shaky)).text()).includes('secret detail'), false);
  assert.equal((await visit(shaky)).status, 200);
  await visit(shaky);
  assert.equal(tries, 2);
});
test('private files and unknown addresses stay closed', async () => {
  for (const path of ['/guest.html', '/owner.html', '/src/app.js', '/vercel.json', '/views/guest.html', '/assets/../package.json', '/api', '/api/index.js', '/assets/', '/nobody']) assert.equal((await ask('example.test', path)).status, 404, path);
  assert.equal((await ask('nobody.example.test', '/')).status, 404);
  assert.equal((await ask('example.test', '/', { method: 'DELETE' })).status, 405);
});
