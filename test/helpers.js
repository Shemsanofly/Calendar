import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { App } from '../src/app.js';
import { openDb } from '../src/store.js';

/** A fresh database, through the same client the site uses. */
export const memoryDb = () => openDb(createClient({ url: ':memory:' }));

export const NOON = 1798102800; // 24 Dec 2026, 12:00 in Zanzibar
export const HOUR = 3600;
export const ZONE = 'Africa/Dar_es_Salaam';

export async function refused(reason, fn) {
  await assert.rejects(async () => fn(), e => { assert.equal(e.reason, reason, e.stack); return true; });
}

/** The whole app with a clock we control. */
export async function makeApp(env = {}) {
  const clock = { now: NOON };
  const db = await memoryDb();
  const app = new App(db, { MAIN_DOMAIN: 'example.test', MAIN_PASSWORD: 'main-password-1', ...env }, () => clock.now);
  return { app, db, clock };
}

/** One visitor with their own cookies. */
export function visitor(app, host, ip = '1.1.1.1') {
  const jar = {};
  const ask = async (method, path, body, at = host) => {
    const r = await app.visit({ method, host: at, path, body, ip, cookie: jar[at] });
    if (r.session !== undefined) jar[at] = r.session;
    return r;
  };
  return { get: (path, at) => ask('GET', path, undefined, at), post: (path, body, at) => ask('POST', path, body, at), jar };
}
