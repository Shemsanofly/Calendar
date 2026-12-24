import test from 'node:test';
import assert from 'node:assert/strict';
import { Villas } from '../src/villas.js';
import { Bookings } from '../src/bookings.js';
import { Throttle } from '../src/logins.js';
import { whatsappLink } from '../src/whatsapp.js';
import { memoryDb, refused, NOON, HOUR, ZONE } from './helpers.js';

async function fresh() {
  const db = await memoryDb(), villas = new Villas(db, 'example.test');
  const id = await villas.create({ name: 'Bahari Villas', slug: 'bahari', phone: '+255 712 345 678' }, 'hash');
  await villas.saveRoom(id, null, 'Garden room', 60);
  await villas.saveRoom(id, null, 'Sea view', '120');
  const [garden, sea] = (await villas.rooms(id)).map(r => r.id);
  const villa = await villas.find(id);
  const book = (now = NOON, v = villa) => new Bookings(db, v, now, ZONE);
  return { db, villas, id, garden, sea, book };
}

test('a request is priced and held for 24 hours', async () => {
  const { book, sea } = await fresh();
  const b = await book().hold(sea, '2026-12-28', '2026-12-31', ' Asha ');
  assert.equal(book().today, '2026-12-24');
  assert.deepEqual([b.total, b.deposit, b.guest, b.expires_at], [360, 108, 'Asha', NOON + 24 * HOUR]);
  assert.deepEqual(await book().busy(), [{ room: sea, in: '2026-12-28', out: '2026-12-31', status: 'held' }]);
});
test('today follows the villa, not the server', async () => {
  const { book } = await fresh();
  assert.equal(book(NOON + 11 * HOUR).today, '2026-12-24'); // 23:00 in Zanzibar
  assert.equal(book(NOON + 12 * HOUR).today, '2026-12-25'); // midnight there, 21:00 UTC
});
test('overlapping dates are refused, back-to-back stays are fine', async () => {
  const { book, garden, sea } = await fresh(), k = book();
  await k.hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  for (const [a, z] of [['2026-12-28', '2026-12-31'], ['2026-12-27', '2026-12-29'], ['2026-12-30', '2027-01-02'], ['2026-12-29', '2026-12-30'], ['2026-12-26', '2027-01-04']]) {
    await refused('taken', () => k.hold(sea, a, z, 'Juma'));
  }
  await k.hold(sea, '2026-12-31', '2027-01-02', 'Juma');
  await k.hold(sea, '2026-12-26', '2026-12-28', 'Neema');
  await k.hold(garden, '2026-12-28', '2026-12-31', 'Omar');
});
test('an unpaid hold opens again after 24 hours', async () => {
  const { book, sea } = await fresh();
  await book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  await refused('taken', () => book(NOON + 24 * HOUR - 1).hold(sea, '2026-12-28', '2026-12-29', 'Juma'));
  assert.deepEqual(await book(NOON + 24 * HOUR).busy(), []);
  await book(NOON + 24 * HOUR).hold(sea, '2026-12-28', '2026-12-29', 'Juma');
});
test('deposit received makes it firm for good', async () => {
  const { book, sea } = await fresh();
  await book().confirm((await book().hold(sea, '2026-12-28', '2026-12-31', 'Asha')).id);
  assert.equal((await book(NOON + 48 * HOUR).busy())[0].status, 'booked');
});
test('a late deposit counts only if the dates are still free', async () => {
  const { book, sea } = await fresh(), late = NOON + 30 * HOUR;
  const asha = await book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  assert.deepEqual(await book(late).upcoming(), []);
  assert.equal((await book(late).expired())[0].guest, 'Asha');
  const juma = await book(late).hold(sea, '2026-12-30', '2027-01-01', 'Juma');
  await refused('taken', () => book(late).confirm(asha.id));
  await book(late).release(juma.id);
  await book(late).confirm(asha.id);
  assert.equal((await book(late).busy())[0].status, 'booked');
});
test('released dates open again and cannot be confirmed afterwards', async () => {
  const { book, sea } = await fresh(), b = await book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  await book().release(b.id);
  assert.deepEqual(await book().busy(), []);
  await refused('gone', () => book().confirm(b.id));
});
test('blocked dates look booked to guests, with no names', async () => {
  const { book, sea } = await fresh();
  await book().block(sea, '2026-12-28', '2026-12-29', 'Airbnb: Lucy');
  assert.deepEqual(await book().busy(), [{ room: sea, in: '2026-12-28', out: '2026-12-29', status: 'booked' }]);
  assert.equal((await book().upcoming())[0].guest, 'Airbnb: Lucy');
});
test('bad dates, names and rooms are refused', async () => {
  const { book, sea } = await fresh(), k = book();
  for (const [a, z] of [['2026-12-23', '2026-12-25'], ['2026-12-28', '2026-12-28'], ['2026-12-29', '2026-12-28'], ['2027-02-30', '2027-03-03'], ['junk', ''], [null, {}], ['2026-12-28', '2027-02-01'], ['2029-01-01', '2029-01-02']]) {
    await refused('invalid', () => k.hold(sea, a, z, 'Asha'));
  }
  for (const name of ['  \n ', '', null, {}, '\u0000\u200b']) await refused('invalid', () => k.hold(sea, '2026-12-28', '2026-12-29', name));
  for (const room of [999, null, '1 OR 1=1', {}]) await refused('invalid', () => k.hold(room, '2026-12-28', '2026-12-29', 'Asha'));
});
test('a changed price is reported, not charged silently', async () => {
  const { book, villas, id, sea } = await fresh();
  await villas.saveRoom(id, sea, 'Sea view', 150);
  await refused('changed', () => book().hold(sea, '2026-12-28', '2026-12-29', 'Asha', 120));
  assert.equal((await book().hold(sea, '2026-12-28', '2026-12-29', 'Asha', 150)).total, 150);
});
test("one villa cannot touch another villa's bookings or rooms", async () => {
  const { book, villas, sea } = await fresh();
  const other = await villas.create({ name: 'Kusi', slug: 'kusi', phone: '255700000000' }, 'hash'), theirs = book(NOON, await villas.find(other));
  const b = await book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  await refused('gone', () => theirs.confirm(b.id));
  await refused('gone', () => theirs.release(b.id));
  await refused('invalid', () => theirs.hold(sea, '2027-01-28', '2027-01-29', 'Juma'));
  await refused('gone', () => villas.saveRoom(other, sea, 'Mine now', 1));
  await refused('gone', () => villas.removeRoom(other, sea, theirs));
  assert.deepEqual(await theirs.busy(), []);
});
test('addresses must be usable and unique', async () => {
  const { villas } = await fresh(), add = more => () => villas.create({ name: 'Kusi', phone: '255700000000', ...more }, 'hash');
  for (const slug of ['bahari', 'www', 'admin', 'assets', 'api', 'has space', '-x', '', null]) await refused('invalid', add({ slug }));
  for (const domain of ['example.test', 'bahari.example.test', 'nodot', 'bad_domain.com']) await refused('invalid', add({ slug: 'kusi', domain }));
  const id = await add({ slug: 'KUSI', domain: 'https://www.Kusi.com/' })();
  assert.deepEqual([(await villas.find(id)).slug, (await villas.find(id)).domain], ['kusi', 'kusi.com']);
  await refused('invalid', add({ slug: 'kusi2', domain: 'kusi.com' }));
});
test('phone numbers need a country code, deposits stay within 0 to 100', async () => {
  const { villas, id } = await fresh(), save = more => () => villas.updateSettings(id, { name: 'Bahari', place: '', currency: '$', deposit_pct: '30', phone: '255713000111', ...more });
  assert.equal((await villas.find(id)).phone, '255712345678');
  for (const phone of ['0712 345 678', '', '12', 'call me', null]) await refused('invalid', save({ phone }));
  for (const deposit_pct of ['101', '-1', '', '3.5', null]) await refused('invalid', save({ deposit_pct }));
  await refused('invalid', save({ currency: 'constructor' }));
  await save({ phone: '00255 713 000 222', deposit_pct: 0 })();
  assert.deepEqual([(await villas.find(id)).phone, (await villas.find(id)).deposit_pct], ['255713000222', 0]);
});
test('a room with coming guests, or the last room, cannot be removed', async () => {
  const { book, villas, id, garden, sea } = await fresh();
  await book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  await refused('invalid', () => villas.removeRoom(id, sea, book()));
  await villas.removeRoom(id, garden, book());
  assert.equal((await villas.rooms(id)).length, 1);
  await refused('invalid', () => villas.removeRoom(id, sea, book(NOON + 200 * 24 * HOUR)));
});
test('too many tries are stopped, then allowed again later', async () => {
  const { db } = await fresh(), t = async now => !!await new Throttle(db, now).allow('login:1', 3, 900);
  assert.deepEqual([await t(NOON), await t(NOON), await t(NOON), await t(NOON), await t(NOON + 901)], [true, true, true, false, true]);
});
test('the WhatsApp message says everything the owner needs', async () => {
  const { book, villas, id, sea } = await fresh(), b = await book().hold(sea, '2026-12-28', '2026-12-31', 'Asha & co');
  const url = whatsappLink(await villas.find(id), b);
  assert.ok(url.startsWith('https://wa.me/255712345678?text='));
  assert.equal(new URL(url).searchParams.get('text'), `Hi, I'm Asha & co. I'd like to book Sea view at Bahari Villas, 28 Dec 2026 to 31 Dec 2026 (3 nights), total $360. I'll send the $108 deposit. Ref ${b.ref}.`);
});
test('a price that changes between reading and saving is reported', async () => {
  const { db, villas, id, sea } = await fresh();
  // The owner's new price lands just before the guest's booking is saved.
  const slow = { ...db, get: async (sql, ...args) => { if (sql.startsWith('INSERT')) await villas.saveRoom(id, sea, 'Sea view', 150); return db.get(sql, ...args); } };
  await refused('changed', async () => new Bookings(slow, await villas.find(id), NOON, ZONE).hold(sea, '2026-12-28', '2026-12-29', 'Asha', 120));
});
test('two villas cannot take the same address at the same moment', async () => {
  const { villas } = await fresh(), add = () => villas.create({ name: 'Kusi', slug: 'kusi', phone: '255700000000' }, 'hash');
  const all = await Promise.allSettled([add(), add(), add()]);
  assert.deepEqual(all.map(x => x.reason?.message ?? 'made').sort(), ['Another villa already uses “kusi”.', 'Another villa already uses “kusi”.', 'made']);
});
