import { Refused, cleanLine, wholeNumber } from './util.js';
import { ACTIVE } from './bookings.js';
import { CURRENCIES } from './whatsapp.js';

// Names that mean something else in a web address.
const RESERVED = ['www', 'admin', 'api', 'assets', 'mail', 'webmail', 'ftp', 'cpanel', 'ns1', 'ns2'];

/** "WWW.Bahari.com:8787" becomes "bahari.com"; anything that isn't a host name becomes "". */
export function cleanHost(host) {
  const h = String(host ?? '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h) && !h.includes('\n') ? h : '';
}

/** A WhatsApp number as digits only, with its country code. "" when it isn't one. */
export function cleanPhone(value) {
  const digits = typeof value === 'string' ? value.replace(/[\s().+-]/g, '').replace(/^00/, '') : '';
  return /^[1-9]\d{8,14}$/.test(digits) ? digits : '';
}

/** The villas on this system: their addresses, settings and rooms. */
export class Villas {
  constructor(db, mainDomain) {
    this.db = db;
    this.mainDomain = mainDomain; // '' until there is a domain
  }

  bySlug(slug) { return this.db.get('SELECT * FROM villas WHERE slug = ?', slug); }

  /** The villa whose own address this is, if any. Takes a clean host. */
  byHost(host) {
    const end = '.' + this.mainDomain;
    if (this.mainDomain && host.endsWith(end)) return this.bySlug(host.slice(0, -end.length));
    return host ? this.db.get('SELECT * FROM villas WHERE domain = ?', host) : undefined;
  }

  async find(id) {
    const v = Number.isInteger(id) ? await this.db.get('SELECT * FROM villas WHERE id = ?', id) : undefined;
    if (!v) throw new Refused('gone', 'That villa no longer exists.');
    return v;
  }

  all() { return this.db.all('SELECT * FROM villas ORDER BY name COLLATE NOCASE'); }

  // ---- Changes ----

  async create(input, passwordHash) {
    const name = this.#name(input.name), phone = this.#phone(input.phone);
    const made = await this.#withAddress(0, input.slug, input.domain, (slug, domain) =>
      this.db.get('INSERT INTO villas (slug, domain, name, phone, password_hash) VALUES (?, ?, ?, ?, ?) RETURNING id', slug, domain, name, phone, passwordHash));
    return made.id;
  }

  async updateAddress(id, slug, domain) {
    await this.find(id);
    await this.#withAddress(id, slug, domain, (s, d) => this.db.run('UPDATE villas SET slug = ?, domain = ? WHERE id = ?', s, d, id));
  }

  async updateSettings(id, input) {
    const pct = wholeNumber(input.deposit_pct, 0, 100);
    if (pct === null) throw new Refused('invalid', 'The deposit must be a whole number from 0 to 100.');
    if (!CURRENCIES.includes(input.currency)) throw new Refused('invalid', 'Choose a currency from the list.');
    await this.db.run('UPDATE villas SET name = ?, place = ?, phone = ?, currency = ?, deposit_pct = ? WHERE id = ?',
      this.#name(input.name), cleanLine(input.place, 80), this.#phone(input.phone), input.currency, pct, id);
  }

  setPasswordHash(id, hash) { return this.db.run('UPDATE villas SET password_hash = ? WHERE id = ?', hash, id); }

  // ---- Rooms ----

  rooms(villaId) {
    return this.db.all('SELECT id, name, price FROM rooms WHERE villa_id = ? AND active = 1 ORDER BY id', villaId);
  }

  async saveRoom(villaId, roomId, name, price) {
    const n = cleanLine(name, 40), p = wholeNumber(price, 1, 100_000_000);
    if (!n) throw new Refused('invalid', 'Give the room a name.');
    if (p === null) throw new Refused('invalid', 'The price must be a whole number, for example 120.');
    const rooms = await this.rooms(villaId);
    if (roomId === null) {
      if (rooms.length >= 30) throw new Refused('invalid', 'A villa can have up to 30 rooms.');
      await this.db.run('INSERT INTO rooms (villa_id, name, price) VALUES (?, ?, ?)', villaId, n, p);
    } else {
      if (!rooms.some(r => r.id === roomId)) throw new Refused('gone', 'That room was already removed.');
      await this.db.run('UPDATE rooms SET name = ?, price = ? WHERE id = ?', n, p, roomId);
    }
  }

  async removeRoom(villaId, roomId, bookings) {
    const rooms = await this.rooms(villaId);
    if (!rooms.some(r => r.id === roomId)) throw new Refused('gone', 'That room was already removed.');
    if (rooms.length === 1) throw new Refused('invalid', 'Keep at least one room. Add the new one first.');
    // Checked again while saving, in case a guest books or another room is removed at this moment.
    const done = await this.db.get(`UPDATE rooms SET active = 0 WHERE id = ? AND (SELECT COUNT(*) FROM rooms WHERE villa_id = ? AND active = 1) > 1
      AND NOT EXISTS (SELECT 1 FROM bookings WHERE room_id = ? AND check_out > ? AND ${ACTIVE}) RETURNING id`, roomId, villaId, roomId, bookings.today, bookings.now);
    if (!done) throw new Refused('invalid', 'That room still has bookings. Release them first.');
  }

  // ---- Checks ----

  #name(value) {
    const name = cleanLine(value, 60);
    if (!name) throw new Refused('invalid', 'Give the villa a name.');
    return name;
  }

  #phone(value) {
    const phone = cleanPhone(value);
    if (!phone) throw new Refused('invalid', 'Write the WhatsApp number with its country code and no leading 0, for example 255712345678.');
    return phone;
  }

  /** Checks the address, then saves. Two people can pick the same one at once, so the database has the last word. */
  async #withAddress(id, slugInput, domainInput, save) {
    const address = await this.#address(id, slugInput, domainInput);
    try {
      return await save(...address);
    } catch (e) {
      if (String(e.code).startsWith('SQLITE_CONSTRAINT')) await this.#address(id, slugInput, domainInput);
      throw e;
    }
  }

  async #address(id, slugInput, domainInput) {
    const slug = typeof slugInput === 'string' ? slugInput.trim().toLowerCase() : '';
    if (!/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) {
      throw new Refused('invalid', 'The short address can use letters, numbers and dashes, for example bahari.');
    }
    if (RESERVED.includes(slug)) throw new Refused('invalid', `“${slug}” is reserved. Choose another short address.`);
    const typed = typeof domainInput === 'string' ? domainInput.trim() : '';
    let domain = null;
    if (typed) {
      domain = cleanHost(typed.replace(/^https?:\/\//i, '').replace(/\/.*$/s, ''));
      if (!domain.includes('.')) throw new Refused('invalid', "Write the villa's own domain like baharivillas.com, or leave it empty.");
      if (this.mainDomain && (domain === this.mainDomain || domain.endsWith('.' + this.mainDomain))) {
        throw new Refused('invalid', "The villa's own domain can't be part of your main domain. Use the short address for that.");
      }
    }
    if (await this.db.get('SELECT 1 FROM villas WHERE slug = ? AND id <> ?', slug, id)) throw new Refused('invalid', `Another villa already uses “${slug}”.`);
    if (domain && await this.db.get('SELECT 1 FROM villas WHERE domain = ? AND id <> ?', domain, id)) throw new Refused('invalid', `Another villa already uses ${domain}.`);
    return [slug, domain];
  }
}
