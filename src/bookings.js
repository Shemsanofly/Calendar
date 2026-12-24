import { Refused, addDays, cleanLine, countNights, dateIn, isDate } from './util.js';

export const HOLD_HOURS = 24;
export const MAX_NIGHTS = 30;
const MAX_DAYS_AHEAD = 548; // 18 months

// "This booking still takes up its dates". Takes the current time as its one argument.
export const ACTIVE = "(status IN ('booked','blocked') OR (status = 'held' AND expires_at > ?))";

// "Another booking has these dates". Takes room, booking to ignore, check-out, check-in and the current time.
const CLASH = `SELECT 1 FROM bookings WHERE room_id = ? AND id <> ? AND check_in < ? AND check_out > ? AND ${ACTIVE}`;
const TAKEN = 'Those dates have just been taken. Please choose others.';
const PRICE_CHANGED = 'The price has just changed. Please check the new total.';

/** One villa's bookings. Dates are nights: the check-out day is free for the next guest. */
export class Bookings {
  constructor(db, villa, now, zone) {
    this.db = db;
    this.villa = villa;
    this.now = now;
    this.today = dateIn(zone, now);
    this.lastDay = addDays(this.today, MAX_DAYS_AHEAD);
  }

  /** What guests may know: which nights are taken, never by whom. */
  busy() {
    return this.db.all(`SELECT room_id AS room, check_in AS "in", check_out AS "out", CASE status WHEN 'held' THEN 'held' ELSE 'booked' END AS status
      FROM bookings WHERE villa_id = ? AND check_out > ? AND ${ACTIVE} ORDER BY check_in, id`, this.villa.id, this.today, this.now);
  }

  /** A guest's request. `expected` is the total the guest was shown. */
  async hold(room, a, z, guestInput, expected) {
    const guest = cleanLine(guestInput, 60);
    if (!guest) throw new Refused('invalid', 'Please write your name.');
    const nights = this.#checkDates(a, z, MAX_NIGHTS);
    const { price } = await this.#room(room), total = nights * price;
    if (typeof expected === 'number' && expected !== total) {
      if (await this.#clash(room, a, z)) throw new Refused('taken', TAKEN);
      throw new Refused('changed', PRICE_CHANGED);
    }
    return this.#insert(room, a, z, { status: 'held', guest, price, total, deposit: Math.round(total * this.villa.deposit_pct / 100), expires: this.now + HOLD_HOURS * 3600 });
  }

  /** The owner closes dates: a booking from elsewhere, repairs, family. */
  async block(room, a, z, note) {
    this.#checkDates(a, z, 366);
    await this.#room(room);
    return this.#insert(room, a, z, { status: 'blocked', guest: cleanLine(note, 60) || 'Blocked by you', price: null, total: 0, deposit: 0, expires: null });
  }

  /** Deposit received. Also works for an expired hold, if nobody took the dates since. */
  async confirm(id) {
    const b = await this.#find(id);
    if (b.status === 'held' && await this.db.get(`UPDATE bookings SET status = 'booked', expires_at = NULL
      WHERE id = ? AND status = 'held' AND NOT EXISTS (${CLASH}) RETURNING id`, id, b.room_id, id, b.check_out, b.check_in, this.now)) return;
    const { status } = await this.#find(id);
    if (status === 'released') throw new Refused('gone', 'Those dates were already released.');
    if (status === 'held') throw new Refused('taken', TAKEN);
  }

  async release(id) { await this.db.run("UPDATE bookings SET status = 'released' WHERE id = ?", (await this.#find(id)).id); }

  /** Everything still taking up dates, soonest first. */
  upcoming() { return this.#list(`check_out > ? AND ${ACTIVE}`, this.today, this.now); }

  /** Requests from the last week that ran out before a deposit came. */
  expired() {
    return this.#list("check_in >= ? AND status = 'held' AND expires_at <= ? AND expires_at > ?", this.today, this.now, this.now - 7 * 86400);
  }

  #list(where, ...args) {
    return this.db.all(`SELECT b.*, r.name AS room FROM bookings b JOIN rooms r ON r.id = b.room_id
      WHERE b.villa_id = ? AND ${where} ORDER BY check_in, b.id`, this.villa.id, ...args);
  }

  async #find(id) {
    const b = Number.isInteger(id) ? (await this.#list('b.id = ?', id))[0] : undefined;
    if (!b) throw new Refused('gone', 'That booking no longer exists.');
    return b;
  }

  async #room(id) {
    const r = Number.isInteger(id) ? await this.db.get('SELECT * FROM rooms WHERE id = ? AND villa_id = ? AND active = 1', id, this.villa.id) : undefined;
    if (!r) throw new Refused('invalid', 'That room is not available any more. Please choose again.');
    return r;
  }

  #clash(room, a, z) { return this.db.get(CLASH, room, 0, z, a, this.now); }

  /** Saves the booking only if the dates are still free, in one step. `price`: the room's price it was worked out from, if any. */
  async #insert(room, a, z, { status, guest, price, total, deposit, expires }) {
    // 32 letters and digits without 0/O or 1/I, so a reference can be read out over the phone.
    const ref = [...crypto.getRandomValues(new Uint8Array(5))].map(n => '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'[n % 32]).join('');
    const made = await this.db.get(`INSERT INTO bookings (villa_id, room_id, ref, check_in, check_out, status, guest, total, deposit, created_at, expires_at)
      SELECT villa_id, id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM rooms
      WHERE id = ? AND villa_id = ? AND active = 1 AND (? IS NULL OR price = ?) AND NOT EXISTS (${CLASH}) RETURNING id`,
    ref, a, z, status, guest, total, deposit, this.now, expires, room, this.villa.id, price, price, room, 0, z, a, this.now);
    if (made) return this.#find(made.id);
    if (await this.#clash(room, a, z)) throw new Refused('taken', TAKEN);
    await this.#room(room);
    throw new Refused('changed', PRICE_CHANGED);
  }

  #checkDates(a, z, maxNights) {
    if (!isDate(a) || !isDate(z)) throw new Refused('invalid', 'Please choose your dates on the calendar.');
    if (a < this.today) throw new Refused('invalid', 'That day has already passed. Please choose a later one.');
    if (z > this.lastDay) throw new Refused('invalid', 'Those dates are too far ahead.');
    const nights = countNights(a, z);
    if (nights < 1) throw new Refused('invalid', 'The check-out day must be after the check-in day.');
    if (nights > maxNights) throw new Refused('invalid', `Please choose up to ${maxNights} nights.`);
    return nights;
  }
}
