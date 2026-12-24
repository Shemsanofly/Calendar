import test from 'node:test';
import assert from 'node:assert/strict';
import { Villas } from '../src/villas.js';
import { Bookings } from '../src/bookings.js';
import { Throttle } from '../src/logins.js';
import { whatsappLink } from '../src/whatsapp.js';
import { memoryDb, refused, NOON, HOUR, ZONE } from './helpers.js';

function fresh() {
  const db = memoryDb(), villas = new Villas(db, 'example.test');
  const id = villas.create({ name: 'Bahari Villas', slug: 'bahari', phone: '+255 712 345 678' }, 'hash');
  villas.saveRoom(id, null, 'Garden room', 60);
  villas.saveRoom(id, null, 'Sea view', '120');
  const [garden, sea] = villas.rooms(id).map(r => r.id);
  const book = (now = NOON, villa = villas.find(id)) => new Bookings(db, villa, now, ZONE);
  return { db, villas, id, garden, sea, book };
}

test('a request is priced and held for 24 hours', () => {
  const { book, sea } = fresh();
  const b = book().hold(sea, '2026-12-28', '2026-12-31', ' Asha ');
  assert.equal(book().today, '2026-12-24');
  assert.deepEqual([b.total, b.deposit, b.guest, b.expires_at], [360, 108, 'Asha', NOON + 24 * HOUR]);
  assert.deepEqual(book().busy(), [{ room: sea, in: '2026-12-28', out: '2026-12-31', status: 'held' }]);
});
test('today follows the villa, not the server', () => {
  const { book } = fresh();
  assert.equal(book(NOON + 11 * HOUR).today, '2026-12-24'); // 23:00 in Zanzibar
  assert.equal(book(NOON + 12 * HOUR).today, '2026-12-25'); // midnight there, 21:00 UTC
});
test('overlapping dates are refused, back-to-back stays are fine', () => {
  const { book, garden, sea } = fresh(), k = book();
  k.hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  for (const [a, z] of [['2026-12-28', '2026-12-31'], ['2026-12-27', '2026-12-29'], ['2026-12-30', '2027-01-02'], ['2026-12-29', '2026-12-30'], ['2026-12-26', '2027-01-04']]) {
    refused('taken', () => k.hold(sea, a, z, 'Juma'));
  }
  k.hold(sea, '2026-12-31', '2027-01-02', 'Juma');
  k.hold(sea, '2026-12-26', '2026-12-28', 'Neema');
  k.hold(garden, '2026-12-28', '2026-12-31', 'Omar');
});
test('an unpaid hold opens again after 24 hours', () => {
  const { book, sea } = fresh();
  book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  refused('taken', () => book(NOON + 24 * HOUR - 1).hold(sea, '2026-12-28', '2026-12-29', 'Juma'));
  assert.deepEqual(book(NOON + 24 * HOUR).busy(), []);
  book(NOON + 24 * HOUR).hold(sea, '2026-12-28', '2026-12-29', 'Juma');
});
test('deposit received makes it firm for good', () => {
  const { book, sea } = fresh();
  book().confirm(book().hold(sea, '2026-12-28', '2026-12-31', 'Asha').id);
  assert.equal(book(NOON + 48 * HOUR).busy()[0].status, 'booked');
});
test('a late deposit counts only if the dates are still free', () => {
  const { book, sea } = fresh(), late = NOON + 30 * HOUR;
  const asha = book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  assert.deepEqual(book(late).upcoming(), []);
  assert.equal(book(late).expired()[0].guest, 'Asha');
  const juma = book(late).hold(sea, '2026-12-30', '2027-01-01', 'Juma');
  refused('taken', () => book(late).confirm(asha.id));
  book(late).release(juma.id);
  book(late).confirm(asha.id);
  assert.equal(book(late).busy()[0].status, 'booked');
});
test('released dates open again and cannot be confirmed afterwards', () => {
  const { book, sea } = fresh(), b = book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  book().release(b.id);
  assert.deepEqual(book().busy(), []);
  refused('gone', () => book().confirm(b.id));
});
test('blocked dates look booked to guests, with no names', () => {
  const { book, sea } = fresh();
  book().block(sea, '2026-12-28', '2026-12-29', 'Airbnb: Lucy');
  assert.deepEqual(book().busy(), [{ room: sea, in: '2026-12-28', out: '2026-12-29', status: 'booked' }]);
  assert.equal(book().upcoming()[0].guest, 'Airbnb: Lucy');
});
test('bad dates, names and rooms are refused', () => {
  const { book, sea } = fresh(), k = book();
  for (const [a, z] of [['2026-12-23', '2026-12-25'], ['2026-12-28', '2026-12-28'], ['2026-12-29', '2026-12-28'], ['2027-02-30', '2027-03-03'], ['junk', ''], [null, {}], ['2026-12-28', '2027-02-01'], ['2029-01-01', '2029-01-02']]) {
    refused('invalid', () => k.hold(sea, a, z, 'Asha'));
  }
  for (const name of ['  \n ', '', null, {}, '\u0000\u200b']) refused('invalid', () => k.hold(sea, '2026-12-28', '2026-12-29', name));
  for (const room of [999, null, '1 OR 1=1', {}]) refused('invalid', () => k.hold(room, '2026-12-28', '2026-12-29', 'Asha'));
});
test('a changed price is reported, not charged silently', () => {
  const { book, villas, id, sea } = fresh();
  villas.saveRoom(id, sea, 'Sea view', 150);
  refused('changed', () => book().hold(sea, '2026-12-28', '2026-12-29', 'Asha', 120));
  assert.equal(book().hold(sea, '2026-12-28', '2026-12-29', 'Asha', 150).total, 150);
});
test("one villa cannot touch another villa's bookings or rooms", () => {
  const { book, villas, sea } = fresh();
  const other = villas.create({ name: 'Kusi', slug: 'kusi', phone: '255700000000' }, 'hash'), theirs = book(NOON, villas.find(other));
  const b = book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  refused('gone', () => theirs.confirm(b.id));
  refused('gone', () => theirs.release(b.id));
  refused('invalid', () => theirs.hold(sea, '2027-01-28', '2027-01-29', 'Juma'));
  refused('gone', () => villas.saveRoom(other, sea, 'Mine now', 1));
  refused('gone', () => villas.removeRoom(other, sea, theirs));
  assert.deepEqual(theirs.busy(), []);
});
test('addresses must be usable and unique', () => {
  const { villas } = fresh(), add = more => () => villas.create({ name: 'Kusi', phone: '255700000000', ...more }, 'hash');
  for (const slug of ['bahari', 'www', 'admin', 'assets', 'api', 'has space', '-x', '', null]) refused('invalid', add({ slug }));
  for (const domain of ['example.test', 'bahari.example.test', 'nodot', 'bad_domain.com']) refused('invalid', add({ slug: 'kusi', domain }));
  const id = add({ slug: 'KUSI', domain: 'https://www.Kusi.com/' })();
  assert.deepEqual([villas.find(id).slug, villas.find(id).domain], ['kusi', 'kusi.com']);
  refused('invalid', add({ slug: 'kusi2', domain: 'kusi.com' }));
});
test('phone numbers need a country code, deposits stay within 0 to 100', () => {
  const { villas, id } = fresh(), save = more => () => villas.updateSettings(id, { name: 'Bahari', place: '', currency: '$', deposit_pct: '30', phone: '255713000111', ...more });
  assert.equal(villas.find(id).phone, '255712345678');
  for (const phone of ['0712 345 678', '', '12', 'call me', null]) refused('invalid', save({ phone }));
  for (const deposit_pct of ['101', '-1', '', '3.5', null]) refused('invalid', save({ deposit_pct }));
  refused('invalid', save({ currency: 'constructor' }));
  save({ phone: '00255 713 000 222', deposit_pct: 0 })();
  assert.deepEqual([villas.find(id).phone, villas.find(id).deposit_pct], ['255713000222', 0]);
});
test('a room with coming guests, or the last room, cannot be removed', () => {
  const { book, villas, id, garden, sea } = fresh();
  book().hold(sea, '2026-12-28', '2026-12-31', 'Asha');
  refused('invalid', () => villas.removeRoom(id, sea, book()));
  villas.removeRoom(id, garden, book());
  assert.equal(villas.rooms(id).length, 1);
  refused('invalid', () => villas.removeRoom(id, sea, book(NOON + 200 * 24 * HOUR)));
});
test('too many tries are stopped, then allowed again later', () => {
  const { db } = fresh(), t = now => new Throttle(db, now).allow('login:1', 3, 900);
  assert.deepEqual([t(NOON), t(NOON), t(NOON), t(NOON), t(NOON + 901)], [true, true, true, false, true]);
});
test('the WhatsApp message says everything the owner needs', () => {
  const { book, villas, id, sea } = fresh(), b = book().hold(sea, '2026-12-28', '2026-12-31', 'Asha & co');
  const url = whatsappLink(villas.find(id), b);
  assert.ok(url.startsWith('https://wa.me/255712345678?text='));
  assert.equal(new URL(url).searchParams.get('text'), `Hi, I'm Asha & co. I'd like to book Sea view at Bahari Villas, 28 Dec 2026 to 31 Dec 2026 (3 nights), total $360. I'll send the $108 deposit. Ref ${b.ref}.`);
});
