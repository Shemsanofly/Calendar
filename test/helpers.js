import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { App } from '../src/app.js';
import { createTables } from '../src/tables.js';

/** The same four calls src/store.js offers on Cloudflare, over an in-memory database. */
export function memoryDb() {
  const db = new DatabaseSync(':memory:');
  const api = {
    all: (sql, ...args) => db.prepare(sql).all(...args).map(r => ({ ...r })),
    get: (sql, ...args) => api.all(sql, ...args)[0],
    run: (sql, ...args) => { db.prepare(sql).run(...args); },
    write(fn) {
      db.exec('BEGIN');
      try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
  createTables(api);
  return api;
}

export const NOON = 1798102800; // 24 Dec 2026, 12:00 in Zanzibar
export const HOUR = 3600;
export const ZONE = 'Africa/Dar_es_Salaam';

export function refused(reason, fn) {
  assert.throws(fn, e => { assert.equal(e.reason, reason, e.stack); return true; });
}

/** The whole app with a clock we control. */
export function makeApp(env = {}) {
  const clock = { now: NOON };
  const db = memoryDb();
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
