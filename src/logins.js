import { Refused } from './util.js';

const DAYS_30 = 30 * 86400;
const ROUNDS = 600_000; // What OWASP advises for PBKDF2 with SHA-256.

const text = s => new TextEncoder().encode(s);
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g) ?? [], b => parseInt(b, 16));

export const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', text(s)));

/** Compares without giving away, by how long it takes, how much was right. */
export function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function stretch(password, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', text(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256));
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) throw new Refused('invalid', 'The password needs at least 8 characters.');
  if (password.length > 200) throw new Refused('invalid', 'The password is too long. Use up to 200 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ROUNDS}$${hex(salt)}$${await stretch(password, salt, ROUNDS)}`;
}

export async function checkPassword(password, stored) {
  if (typeof password !== 'string' || password.length > 200) return false;
  const [, rounds, salt, hash] = stored.split('$');
  return sameText(await stretch(password, unhex(salt), Number(rounds)), hash);
}

/** Who is logged in. The visitor's cookie holds a random key; only its fingerprint is stored. */
export class Sessions {
  constructor(db, now) {
    this.db = db;
    this.now = now;
  }

  /** `badge` names who this is and their current password, so a new password ends old logins. */
  async start(badge) {
    const key = hex(crypto.getRandomValues(new Uint8Array(32))), id = await sha256(key);
    await this.db.run('DELETE FROM sessions WHERE ends <= ?', this.now);
    await this.db.run('INSERT INTO sessions (id, badge, ends) VALUES (?, ?, ?)', id, badge, this.now + DAYS_30);
    return key;
  }

  async has(key, badge) {
    if (!key) return false;
    return !!await this.db.get('SELECT 1 FROM sessions WHERE id = ? AND badge = ? AND ends > ?', await sha256(key), badge, this.now);
  }

  async end(key) {
    if (key) await this.db.run('DELETE FROM sessions WHERE id = ?', await sha256(key));
  }
}

/** Limits how often one visitor can try something (log in, request dates). */
export class Throttle {
  constructor(db, now) {
    this.db = db;
    this.now = now;
  }

  /** Counts this try and returns its number. Undefined when `max` were already made in the last `seconds`. */
  async allow(who, max, seconds) {
    await this.db.run('DELETE FROM tries WHERE at < ?', this.now - 86400);
    const made = await this.db.get(`INSERT INTO tries (who, at) SELECT ?, ?
      WHERE (SELECT COUNT(*) FROM tries WHERE who = ? AND at > ?) < ? RETURNING rowid AS id`, who, this.now, who, this.now - seconds, max);
    return made?.id;
  }

  /** Takes back one try, by its number. */
  undo(id) { return this.db.run('DELETE FROM tries WHERE rowid = ?', id); }

  clear(who) { return this.db.run('DELETE FROM tries WHERE who = ?', who); }
}
