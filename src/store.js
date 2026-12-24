import { TABLES } from './tables.js';

/**
 * The shared database. Vercel runs several copies of this site at once, all using this one store,
 * so anything that has to be checked before it is saved does both in a single statement.
 */
export async function openDb(client) {
  await client.batch(TABLES, 'write');
  const all = async (sql, ...args) => {
    const { columns, rows } = await client.execute({ sql, args });
    return rows.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]])));
  };
  return { all, get: async (sql, ...args) => (await all(sql, ...args))[0], run: async (sql, ...args) => { await all(sql, ...args); } };
}
