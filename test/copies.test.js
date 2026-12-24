// Vercel runs several copies of the site at once. Here each copy has its own connection to one database.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { App } from '../src/app.js';
import { openDb } from '../src/store.js';
import { visitor, NOON } from './helpers.js';

const dir = mkdtempSync(join(tmpdir(), 'villa-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('many guests on different copies: only one gets the dates', async () => {
  const url = 'file:' + join(dir, 'villas.db'), copies = [];
  for (let i = 0; i < 4; i++) copies.push(new App(await openDb(createClient({ url })), { MAIN_PASSWORD: 'main-password-1' }, () => NOON));
  const main = visitor(copies[0], 'localhost'), owner = visitor(copies[1], 'localhost');
  await main.post('/admin/api/login', { password: 'main-password-1' });
  await main.post('/admin/api/villa', { name: 'Bahari', slug: 'bahari', phone: '255712345678', password: 'karibu-sana' });
  await owner.post('/bahari/admin/api/login', { password: 'karibu-sana' });
  await owner.post('/bahari/admin/api/room', { name: 'Sea view', price: 120 });

  const ask = i => visitor(copies[i % 4], 'localhost', `2.2.2.${i}`).post('/bahari/api/hold', { room: 1, in: '2026-12-28', out: `2026-12-${29 + i % 3}`, name: `Guest ${i}` });
  const answers = await Promise.all([...Array(24).keys()].map(ask));
  assert.deepEqual(answers.map(r => r.status).sort(), [201, ...Array(23).fill(409)]);
  assert.equal((await owner.get('/bahari/admin')).state.upcoming.length, 1);
});
