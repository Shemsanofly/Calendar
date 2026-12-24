import { DurableObject } from 'cloudflare:workers';
import { App } from './app.js';
import { createTables } from './tables.js';

/** The one shared store. Cloudflare runs a single copy, so two bookings can never cross. */
export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const { storage } = ctx, all = (sql, ...args) => storage.sql.exec(sql, ...args).toArray();
    const db = {
      all,
      get: (sql, ...args) => all(sql, ...args)[0],
      run: (sql, ...args) => { all(sql, ...args); },
      write: fn => storage.transactionSync(fn),
    };
    createTables(db);
    this.app = new App(db, env);
  }

  visit(request) { return this.app.visit(request); }
}
