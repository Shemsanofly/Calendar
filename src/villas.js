import { Refused, cleanLine, wholeNumber } from './util.js';
import { CURRENCIES } from './whatsapp.js';

// Names that mean something else in a web address.
const RESERVED = ['www', 'admin', 'api', 'assets', 'mail', 'webmail', 'ftp', 'cpanel', 'ns1', 'ns2'];

/** "WWW.Bahari.com:8787" becomes "bahari.com"; anything that isn't a host name becomes "". */
export function cleanHost(host) {
  const h = String(host ?? '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h) && !h.includes('\n') ? h : '';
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

  find(id) {
    const v = Number.isInteger(id) ? this.db.get('SELECT * FROM villas WHERE id = ?', id) : undefined;
    if (!v) throw new Refused('gone', 'That villa no longer exists.');
    return v;
  }

  all() { return this.db.all('SELECT * FROM villas ORDER BY name COLLATE NOCASE'); }

  // ---- Changes ----

  create(input, passwordHash) {
    return this.db.write(() => {
      const name = this.#name(input.name), phone = this.#phone(input.phone);
      const [slug, domain] = this.#address(0, input.slug, input.domain);
      return this.db.get('INSERT INTO villas (slug, domain, name, phone, password_hash) VALUES (?, ?, ?, ?, ?) RETURNING id', slug, domain, name, phone, passwordHash).id;
    });
  }

  updateAddress(id, slug, domain) {
    this.db.write(() => {
      const [s, d] = this.#address(this.find(id).id, slug, domain);
      this.db.run('UPDATE villas SET slug = ?, domain = ? WHERE id = ?', s, d, id);
    });
  }

  updateSettings(id, input) {
    const pct = wholeNumber(input.deposit_pct, 0, 100);
    if (pct === null) throw new Refused('invalid', 'The deposit must be a whole number from 0 to 100.');
    if (!CURRENCIES.includes(input.currency)) throw new Refused('invalid', 'Choose a currency from the list.');
    this.db.run('UPDATE villas SET name = ?, place = ?, phone = ?, currency = ?, deposit_pct = ? WHERE id = ?',
      this.#name(input.name), cleanLine(input.place, 80), this.#phone(input.phone), input.currency, pct, id);
  }

  setPasswordHash(id, hash) { this.db.run('UPDATE villas SET password_hash = ? WHERE id = ?', hash, id); }

  // ---- Rooms ----

  rooms(villaId) {
    return this.db.all('SELECT id, name, price FROM rooms WHERE villa_id = ? AND active = 1 ORDER BY id', villaId);
  }

  saveRoom(villaId, roomId, name, price) {
    const n = cleanLine(name, 40), p = wholeNumber(price, 1, 100_000_000);
    if (!n) throw new Refused('invalid', 'Give the room a name.');
    if (p === null) throw new Refused('invalid', 'The price must be a whole number, for example 120.');
    const rooms = this.rooms(villaId);
    if (roomId === null) {
      if (rooms.length >= 30) throw new Refused('invalid', 'A villa can have up to 30 rooms.');
      this.db.run('INSERT INTO rooms (villa_id, name, price) VALUES (?, ?, ?)', villaId, n, p);
    } else {
      if (!rooms.some(r => r.id === roomId)) throw new Refused('gone', 'That room was already removed.');
      this.db.run('UPDATE rooms SET name = ?, price = ? WHERE id = ?', n, p, roomId);
    }
  }

  removeRoom(villaId, roomId, bookings) {
    this.db.write(() => {
      const rooms = this.rooms(villaId);
      if (!rooms.some(r => r.id === roomId)) throw new Refused('gone', 'That room was already removed.');
      if (rooms.length === 1) throw new Refused('invalid', 'Keep at least one room. Add the new one first.');
      if (bookings.busy().some(b => b.room === roomId)) throw new Refused('invalid', 'That room still has bookings. Release them first.');
      this.db.run('UPDATE rooms SET active = 0 WHERE id = ?', roomId);
    });
  }

  // ---- Checks ----

  #name(value) {
    const name = cleanLine(value, 60);
    if (!name) throw new Refused('invalid', 'Give the villa a name.');
    return name;
  }

  #phone(value) {
    const digits = typeof value === 'string' ? value.replace(/[\s().+-]/g, '').replace(/^00/, '') : '';
    if (!/^[1-9]\d{8,14}$/.test(digits)) {
      throw new Refused('invalid', 'Write the WhatsApp number with its country code and no leading 0, for example 255712345678.');
    }
    return digits;
  }

  #address(id, slugInput, domainInput) {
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
    if (this.db.get('SELECT 1 FROM villas WHERE slug = ? AND id <> ?', slug, id)) throw new Refused('invalid', `Another villa already uses “${slug}”.`);
    if (domain && this.db.get('SELECT 1 FROM villas WHERE domain = ? AND id <> ?', domain, id)) throw new Refused('invalid', `Another villa already uses ${domain}.`);
    return [slug, domain];
  }
}
