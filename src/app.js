import { Refused, addDays, dateIn, timeIn } from './util.js';
import { Villas, cleanHost, cleanPhone } from './villas.js';
import { Bookings, HOLD_HOURS, MAX_NIGHTS } from './bookings.js';
import { Sessions, Throttle, checkPassword, hashPassword, sameText, sha256 } from './logins.js';
import { whatsappLink } from './whatsapp.js';

const message = (status, title, text) => ({ status, page: 'message', title, fill: { heading: title, text } });
const notFound = () => message(404, 'Page not found', 'Please check the address.');
const answer = (status, json) => ({ status, json });
const isRecord = x => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * Decides what each visitor gets: which villa, which page, and what they may do.
 * It returns a plain description; web.js turns that into the web page.
 */
export class App {
  constructor(db, env, clock = () => Math.floor(Date.now() / 1000)) {
    this.db = db;
    this.clock = clock;
    this.zone = env.TIMEZONE || 'Africa/Dar_es_Salaam';
    this.mainPassword = env.MAIN_PASSWORD || '';
    this.contact = cleanPhone(env.CONTACT_PHONE);
    this.mainDomain = cleanHost(env.MAIN_DOMAIN);
    this.villas = new Villas(db, this.mainDomain);
  }

  /** @param {{method:string, host:string, path:string, body?:any, cookie?:string, ip:string}} v */
  async visit(v) {
    const host = cleanHost(v.host);
    let path = v.path.replace(/\/+$/, ''), base = '';
    let villa = await this.villas.byHost(host);
    if (!villa) {
      if (!this.#isMain(host)) return message(404, 'No villa here', 'Please check the address you were given.');
      // On the main address a villa is also at /bahari. That works before there is a domain.
      const first = path.split('/')[1] ?? '';
      if (first && first !== 'admin') {
        villa = await this.villas.bySlug(first);
        if (!villa) return notFound();
        base = '/' + first;
        path = path.slice(base.length);
      }
    }
    const visit = { ...v, host: v.host.toLowerCase(), base, villa, now: this.clock(), post: v.method === 'POST', body: isRecord(v.body) ? v.body : {} };
    const result = await this.#route(visit, path);
    return { ...result, base };
  }

  #isMain(host) {
    return host !== '' && (!this.mainDomain || host === this.mainDomain || host.endsWith('.vercel.app') || host === 'localhost' || host === '127.0.0.1');
  }

  async #route(v, path) {
    if (path === '/admin' || path.startsWith('/admin/')) return this.#admin(v, path.slice('/admin'.length));
    if (!v.villa) return path === '' && !v.post ? this.#home(v) : notFound();
    if (path === '' && !v.post) {
      const { name, place, phone } = v.villa;
      return { status: 200, page: 'guest', title: name, state: await this.#calendar(v), fill: { heading: name, place, phone } };
    }
    if (path === '/api/state' && !v.post) return answer(200, await this.#calendar(v));
    if (path === '/api/hold' && v.post) return this.#hold(v);
    return notFound();
  }

  /** The welcome page, with a sample calendar to try. */
  #home(v) {
    const today = dateIn(this.zone, v.now), example = this.mainDomain ? `your-villa.${this.mainDomain}` : `${v.host}/your-villa`;
    return { status: 200, page: 'home', title: 'Villa Nights', state: { today, lastDay: addDays(today, 180), holdHours: HOLD_HOURS },
      fill: { example, phone: this.contact, noContact: this.contact ? '' : 'hidden' } };
  }

  #bookings(v) { return new Bookings(this.db, v.villa, v.now, this.zone); }

  /** Everything the calendar needs, and nothing a guest shouldn't see. */
  async #calendar(v) {
    const b = this.#bookings(v), [rooms, busy] = await Promise.all([this.villas.rooms(v.villa.id), b.busy()]);
    return {
      today: b.today, lastDay: b.lastDay, maxNights: MAX_NIGHTS, holdHours: HOLD_HOURS,
      currency: v.villa.currency, depositPct: v.villa.deposit_pct,
      rooms, busy,
    };
  }

  // ---- Guests ----

  async #hold(v) {
    const limit = new Throttle(this.db, v.now), who = `hold:${v.villa.id}:${v.ip}`;
    const counted = await limit.allow(who, 10, 3600);
    if (!counted) {
      return answer(429, { reason: 'slow', error: "That's a lot of requests. Please try again in an hour, or message us on WhatsApp." });
    }
    try {
      const { room, in: a, out: z, name, total } = v.body;
      const b = await this.#bookings(v).hold(room, a, z, name, total);
      return answer(201, { ref: b.ref, until: timeIn(this.zone, b.expires_at), expires: b.expires_at, link: whatsappLink(v.villa, b), state: await this.#calendar(v) });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      // Only dates actually held count. Many phones can share one connection.
      await limit.undo(counted);
      return answer(e.reason === 'invalid' ? 422 : 409, { reason: e.reason, error: e.message, state: await this.#calendar(v) });
    }
  }

  // ---- Owners (at a villa) and whoever runs the system (at the main address) ----

  async #admin(v, path) {
    const sessions = new Sessions(this.db, v.now);
    const inside = await sessions.has(v.cookie, await this.#badge(v));
    const state = () => (v.villa ? this.#ownerState(v) : this.#mainState(v));
    if (!v.post) {
      if (path === '') {
        return inside ? { status: 200, page: v.villa ? 'owner' : 'main', title: v.villa?.name ?? 'Villas', state: await state(), fill: { heading: v.villa?.name } }
          : { status: 200, page: 'login', title: 'Log in', fill: { heading: v.villa?.name ?? 'Villa Nights' } };
      }
      if (path !== '/api/state' && (path !== '/backup' || v.villa)) return notFound();
      if (!inside) return answer(401, { error: 'Please log in again.' });
      return path === '/backup' ? { status: 200, download: await this.#backup(v) } : answer(200, { state: await state() });
    }
    const action = path.startsWith('/api/') ? path.slice('/api/'.length) : '';
    try {
      if (action === 'login') return { ...answer(200, {}), session: await this.#login(v, sessions) };
      if (!inside) return answer(401, { error: 'Please log in again.' });
      if (action === 'logout') {
        await sessions.end(v.cookie);
        return { ...answer(200, {}), session: '' };
      }
      const done = await (v.villa ? this.#ownerAction(v, action, sessions) : this.#mainAction(v, action));
      if (!done) return answer(404, { error: 'Please reload the page and try again.' });
      const { say, session } = typeof done === 'string' ? { say: done } : done;
      if (v.villa) v.villa = await this.villas.find(v.villa.id);
      return { ...answer(200, { say, state: await state() }), ...(session && { session }) };
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      return answer(e.reason === 'invalid' ? 422 : 409, { error: e.message, ...(inside && { state: await state() }) });
    }
  }

  async #ownerState(v) {
    const b = this.#bookings(v), { name, place, phone, currency, deposit_pct } = v.villa;
    const show = x => ({ id: x.id, ref: x.ref, room: x.room, in: x.check_in, out: x.check_out, status: x.status, guest: x.guest, total: x.total, deposit: x.deposit,
      until: x.expires_at && timeIn(this.zone, x.expires_at) });
    const [calendar, upcoming, expired] = await Promise.all([this.#calendar(v), b.upcoming(), b.expired()]);
    return { villa: { name, place, phone, currency, deposit_pct }, calendar, upcoming: upcoming.map(show), expired: expired.map(show) };
  }

  async #mainState(v) {
    const at = x => x.domain ?? (this.mainDomain ? `${x.slug}.${this.mainDomain}` : `${v.host}/${x.slug}`);
    return { mainDomain: this.mainDomain, host: v.host, villas: (await this.villas.all()).map(x => ({ id: x.id, name: x.name, slug: x.slug, domain: x.domain, address: at(x) })) };
  }

  async #ownerAction(v, action, sessions) {
    const { id } = v.villa, b = this.#bookings(v), x = v.body;
    switch (action) {
      case 'confirm': await b.confirm(x.id); return 'Booked. The dates are closed for other guests.';
      case 'release': await b.release(x.id); return 'Released. The dates are open again.';
      case 'block': await b.block(x.room, x.in, x.out, x.note); return "Blocked. Guests can't book those dates.";
      case 'settings': await this.villas.updateSettings(id, x); return 'Details saved.';
      case 'room': await this.villas.saveRoom(id, x.id ?? null, x.name, x.price); return 'Room saved.';
      case 'room-remove': await this.villas.removeRoom(id, x.id, b); return 'Room removed.';
      case 'password': {
        await this.#countLogin(v);
        if (!await checkPassword(x.current, v.villa.password_hash)) throw new Refused('invalid', 'The current password is wrong.');
        await this.villas.setPasswordHash(id, await hashPassword(x.new));
        v.villa = await this.villas.find(id);
        return { say: 'Password changed. Other devices are logged out.', session: await sessions.start(await this.#badge(v)) };
      }
    }
  }

  async #mainAction(v, action) {
    const x = v.body;
    switch (action) {
      case 'villa': {
        const id = await this.villas.create(x, await hashPassword(x.password));
        const made = (await this.#mainState(v)).villas.find(y => y.id === id);
        return `${made.name} is ready. Next, log in at ${made.address}/admin and add its rooms.`;
      }
      case 'address': await this.villas.updateAddress(x.id, x.slug, x.domain); return 'Address saved.';
      case 'password': {
        const villa = await this.villas.find(x.id);
        await this.villas.setPasswordHash(villa.id, await hashPassword(x.new));
        return `New password set for ${villa.name}. Its owner has to log in again.`;
      }
    }
  }

  /** Everything except passwords and logins. */
  async #backup(v) {
    const [villas, rooms, bookings] = await Promise.all([
      this.db.all('SELECT id, slug, domain, name, place, phone, currency, deposit_pct FROM villas ORDER BY id'),
      this.db.all('SELECT * FROM rooms ORDER BY id'),
      this.db.all('SELECT * FROM bookings ORDER BY id'),
    ]);
    return {
      name: `villas-${new Bookings(this.db, null, v.now, this.zone).today}.json`,
      data: { villas, rooms, bookings },
    };
  }

  // ---- Login ----

  /** Ties a login to this one villa and to its current password. */
  async #badge(v) {
    return v.villa ? `villa:${v.villa.id}:${v.villa.password_hash}` : `main:${await sha256(this.mainPassword)}`;
  }

  async #countLogin(v) {
    const who = `login:${v.villa?.id ?? 'main'}:${v.ip}`, limit = new Throttle(this.db, v.now);
    if (!await limit.allow(who, 10, 900)) throw new Refused('invalid', 'Too many tries. Please wait 15 minutes.');
    return () => limit.clear(who);
  }

  async #login(v, sessions) {
    if (!v.villa && this.mainPassword.length < 10) {
      throw new Refused('invalid', 'First set MAIN_PASSWORD in the Vercel settings, with at least 10 characters, then redeploy.');
    }
    const clear = await this.#countLogin(v), given = v.body.password;
    const ok = v.villa ? await checkPassword(given, v.villa.password_hash)
      : typeof given === 'string' && sameText(await sha256(given), await sha256(this.mainPassword));
    if (!ok) throw new Refused('invalid', 'Wrong password. Please try again.');
    await clear();
    return sessions.start(await this.#badge(v));
  }
}
