/** Creates the tables the first time. Safe to run on every start. */
export function createTables(db) {
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS villas (
      id INTEGER PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      domain TEXT UNIQUE,
      name TEXT NOT NULL,
      place TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT '$',
      deposit_pct INTEGER NOT NULL DEFAULT 30,
      password_hash TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY,
      villa_id INTEGER NOT NULL REFERENCES villas(id),
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1)`,
    'CREATE INDEX IF NOT EXISTS rooms_villa ON rooms(villa_id)',
    `CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY,
      villa_id INTEGER NOT NULL REFERENCES villas(id),
      room_id INTEGER NOT NULL REFERENCES rooms(id),
      ref TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('held','booked','blocked','released')),
      guest TEXT NOT NULL,
      total INTEGER NOT NULL DEFAULT 0,
      deposit INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      expires_at INTEGER)`,
    'CREATE INDEX IF NOT EXISTS bookings_room ON bookings(room_id, check_out)',
    'CREATE INDEX IF NOT EXISTS bookings_villa ON bookings(villa_id, check_out)',
    'CREATE TABLE IF NOT EXISTS tries (who TEXT NOT NULL, at INTEGER NOT NULL)',
    'CREATE INDEX IF NOT EXISTS tries_who ON tries(who, at)',
    'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, badge TEXT NOT NULL, ends INTEGER NOT NULL)',
  ]) db.run(sql);
}
