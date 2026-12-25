import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp, visitor, HOUR } from './helpers.js';

/** A running system: one villa with two rooms, its owner logged in. */
async function open(env) {
  const all = await makeApp(env), main = visitor(all.app, 'example.test'), owner = visitor(all.app, 'bahari.example.test');
  await main.post('/admin/api/login', { password: 'main-password-1' });
  const made = await main.post('/admin/api/villa', { name: 'Bahari', slug: 'bahari', phone: '255712345678', password: 'karibu-sana' });
  assert.equal(made.status, 200, JSON.stringify(made));
  await main.post('/admin/api/villa', { name: 'Kusi', slug: 'kusi', phone: '255700000000', password: 'kusi-password' });
  await owner.post('/admin/api/login', { password: 'karibu-sana' });
  await owner.post('/admin/api/room', { name: 'Garden room', price: '60' });
  await owner.post('/admin/api/room', { name: 'Sea view', price: '120' });
  return { ...all, main, owner, guest: visitor(all.app, 'bahari.example.test', '2.2.2.2') };
}
const stay = (room, a, z, name = 'Asha') => ({ room, in: a, out: z, name });

// Side by side, because making passwords hard to guess also makes them slow to check.
describe('the app', { concurrency: true }, () => {
test('the web address picks the villa', async () => {
  const { app, main, guest } = await open();
  await main.post('/admin/api/address', { id: 1, slug: 'bahari', domain: 'baharivillas.com' });
  const title = async (host, path = '/') => { const r = await visitor(app, host).get(path); return `${r.status} ${r.title}`; };
  for (const host of ['bahari.example.test', 'BAHARI.example.test:8787', 'www.bahari.example.test', 'baharivillas.com', 'www.baharivillas.com', 'baharivillas.com.']) assert.equal(await title(host), '200 Bahari', host);
  for (const host of ['nobody.example.test', 'x.bahari.example.test', 'evil.com', '', 'bahari.example.test\n']) assert.equal(await title(host), '404 No villa here', JSON.stringify(host));
  assert.equal(await title('example.test', '/bahari'), '200 Bahari');
  assert.equal(await title('example.test', '/bahari/'), '200 Bahari');
  assert.equal(await title('example.test', '/bahari/admin'), '200 Log in');
  assert.equal(await title('example.test'), '200 Villa Nights');
  for (const path of ['/nobody', '/bahari/nothing', '/admin/nothing', '/guest.html']) assert.equal((await main.get(path)).status, 404, path);
  assert.equal((await guest.get('/kusi')).status, 404);
});
test('the welcome page shows a contact button only when there is a number', async () => {
  const home = async env => (await visitor((await makeApp(env)).app, 'example.test').get('/'));
  const { page, fill, state } = await home({ CONTACT_PHONE: '+255 712 345 678' });
  assert.deepEqual([page, fill.phone, fill.noContact, fill.example], ['home', '255712345678', '', 'your-villa.example.test']);
  assert.deepEqual([state.today, state.lastDay], ['2026-12-24', '2027-06-22']);
  for (const CONTACT_PHONE of [undefined, '', '0712 345 678', 'call me']) assert.equal((await home({ CONTACT_PHONE })).fill.noContact, 'hidden');
  assert.equal((await home({ MAIN_DOMAIN: undefined })).fill.example, 'example.test/your-villa');
});
test('it works before there is a domain', async () => {
  const { app } = await open({ MAIN_DOMAIN: undefined });
  const host = 'villa-calendar.vercel.app', main = visitor(app, host);
  await main.post('/admin/api/login', { password: 'main-password-1' });
  assert.equal((await main.get('/admin')).state.villas[0].address, `${host}/bahari`);
  const page = await visitor(app, host).get('/bahari');
  assert.deepEqual([page.page, page.base], ['guest', '/bahari']);
});
test('the main page needs its password', async () => {
  const { app, main } = await open(), stranger = visitor(app, 'example.test', '9.9.9.9');
  assert.equal((await stranger.get('/admin')).page, 'login');
  assert.equal((await stranger.get('/admin/backup')).status, 401);
  assert.equal((await stranger.post('/admin/api/villa', { name: 'X' })).status, 401);
  assert.equal((await stranger.post('/admin/api/login', { password: 'nope' })).status, 422);
  assert.equal((await stranger.post('/admin/api/login', { password: { a: 1 } })).status, 422);
  assert.equal((await main.get('/admin')).page, 'main');
  assert.equal(JSON.stringify((await main.get('/admin')).state).includes('pbkdf2'), false);
});
test('a missing or short main password never lets anyone in', async () => {
  for (const MAIN_PASSWORD of [undefined, '', 'short']) {
    const v = visitor((await makeApp({ MAIN_PASSWORD })).app, 'example.test');
    for (const password of [undefined, '', 'undefined', 'short']) assert.equal((await v.post('/admin/api/login', { password })).status, 422);
    assert.equal((await v.get('/admin')).page, 'login');
  }
});
test('a guest request shows for everyone, without the name', async () => {
  const { app, owner, guest } = await open();
  const r = await guest.post('/api/hold', stay(2, '2026-12-28', '2026-12-31'));
  assert.equal(r.status, 201);
  assert.equal(r.json.until, 'Fri 25 Dec, 12:00');
  const seen = await visitor(app, 'bahari.example.test').get('/');
  assert.deepEqual(seen.state.busy, [{ room: 2, in: '2026-12-28', out: '2026-12-31', status: 'held' }]);
  assert.equal(JSON.stringify(seen).includes('Asha'), false);
  assert.equal((await owner.get('/admin')).state.upcoming[0].guest, 'Asha');
});
test('a refused request comes back with fresh dates', async () => {
  const { guest } = await open();
  await guest.post('/api/hold', stay(2, '2026-12-28', '2026-12-31'));
  const r = await guest.post('/api/hold', stay(2, '2026-12-29', '2026-12-30'));
  assert.deepEqual([r.status, r.json.reason, r.json.state.busy.length], [409, 'taken', 1]);
  for (const junk of [undefined, null, [], 'x', { room: [], in: {}, out: 7, name: [] }]) assert.equal((await guest.post('/api/hold', junk)).status, 422);
});
test('the owner confirms, blocks, releases, and edits rooms and settings', async () => {
  const { owner, guest } = await open();
  await guest.post('/api/hold', stay(2, '2026-12-28', '2026-12-31'));
  const busy = async () => (await guest.get('/api/state')).json.busy;
  assert.equal((await owner.post('/admin/api/confirm', { id: 1 })).status, 200);
  assert.equal((await busy())[0].status, 'booked');
  await owner.post('/admin/api/block', { room: 1, in: '2027-01-05', out: '2027-01-07', note: 'Repairs' });
  assert.equal((await busy()).length, 2);
  const r = await owner.post('/admin/api/release', { id: 1 });
  assert.equal(r.json.state.upcoming.length, 1);
  assert.equal((await busy()).length, 1);
  await owner.post('/admin/api/settings', { name: 'Bahari', place: 'Paje', phone: '255712345678', currency: 'TSh', deposit_pct: 50 });
  assert.deepEqual([(await guest.get('/')).state.currency, (await guest.get('/')).state.depositPct], ['TSh', 50]);
  assert.equal((await owner.post('/admin/api/room', { id: 1, name: 'Garden', price: 'abc' })).status, 422);
  assert.equal((await owner.post('/admin/api/nonsense', {})).status, 404);
});
test('owner actions need a login, and a login works for its own villa only', async () => {
  const { app, owner, guest } = await open();
  const block = { room: 1, in: '2027-01-05', out: '2027-01-07' };
  assert.equal((await guest.post('/admin/api/block', block)).status, 401);
  assert.equal((await guest.get('/admin/api/state')).status, 401);
  for (const host of ['kusi.example.test', 'example.test']) {
    owner.jar[host] = owner.jar['bahari.example.test'];
    assert.equal((await owner.get('/admin', host)).page, 'login', host);
  }
  assert.equal((await visitor(app, 'bahari.example.test').get('/admin')).page, 'login');
  assert.deepEqual((await guest.get('/api/state')).json.busy, []);
});
test('changing the password logs out other devices, and logging out ends the login', async () => {
  const { app, main, owner } = await open(), phone = visitor(app, 'bahari.example.test', '3.3.3.3');
  await phone.post('/admin/api/login', { password: 'karibu-sana' });
  assert.equal((await phone.get('/admin')).page, 'owner');
  assert.equal((await owner.post('/admin/api/password', { current: 'wrong', new: 'mpya-kabisa' })).status, 422);
  assert.equal((await owner.post('/admin/api/password', { current: 'karibu-sana', new: 'short' })).status, 422);
  assert.equal((await owner.post('/admin/api/password', { current: 'karibu-sana', new: 'mpya-kabisa' })).status, 200);
  assert.equal((await phone.get('/admin')).page, 'login');
  assert.equal((await owner.get('/admin')).page, 'owner');
  const old = owner.jar['bahari.example.test'];
  await owner.post('/admin/api/logout', {});
  owner.jar['bahari.example.test'] = old;
  assert.equal((await owner.get('/admin')).page, 'login');
  await phone.post('/admin/api/login', { password: 'mpya-kabisa' });
  await main.post('/admin/api/password', { id: 1, new: 'reset-by-main' });
  assert.equal((await phone.get('/admin')).page, 'login');
});
test('a login ends after 30 days', async () => {
  const { owner, clock } = await open();
  clock.now += 29 * 24 * HOUR;
  assert.equal((await owner.get('/admin')).page, 'owner');
  clock.now += 2 * 24 * HOUR;
  assert.equal((await owner.get('/admin')).page, 'login');
});
test('password guessing is slowed down, for that visitor only', async () => {
  const { app, clock } = await open(), thief = visitor(app, 'kusi.example.test', '6.6.6.6');
  for (let i = 0; i < 10; i++) await thief.post('/admin/api/login', { password: `guess${i}` });
  assert.match((await thief.post('/admin/api/login', { password: 'kusi-password' })).json.error, /Too many tries/);
  assert.equal((await visitor(app, 'kusi.example.test', '7.7.7.7').post('/admin/api/login', { password: 'kusi-password' })).status, 200);
  clock.now += 901;
  // All at once doesn't get past the limit either.
  const burst = await Promise.all([...Array(30).keys()].map(i => thief.post('/admin/api/login', { password: `guess${i}` })));
  assert.equal(burst.filter(r => r.json.error.startsWith('Wrong password')).length, 10);
  clock.now += 901;
  assert.equal((await thief.post('/admin/api/login', { password: 'kusi-password' })).status, 200);
});
test('one visitor cannot fill the calendar, but refused requests do not count', async () => {
  const { guest } = await open(), day = n => new Date(Date.UTC(2027, 1, n)).toISOString().slice(0, 10);
  for (let i = 0; i < 15; i++) assert.equal((await guest.post('/api/hold', stay(2, day(1), day(2), ''))).status, 422);
  for (let i = 1; i <= 10; i++) assert.equal((await guest.post('/api/hold', stay(2, day(i), day(i + 1)))).status, 201);
  assert.equal((await guest.post('/api/hold', stay(2, day(20), day(21)))).status, 429);
});
test('the backup has the bookings but no logins', async () => {
  const { main, guest } = await open();
  await guest.post('/api/hold', stay(2, '2026-12-28', '2026-12-31'));
  const r = await main.get('/admin/backup');
  assert.equal(r.download.name, 'villas-2026-12-24.json');
  assert.deepEqual(Object.keys(r.download.data), ['villas', 'rooms', 'bookings']);
  assert.equal(r.download.data.bookings[0].guest, 'Asha');
  assert.equal(JSON.stringify(r).includes('pbkdf2'), false);
});
});
