/** Something the person asked for can't be done. The message is written for them. */
export class Refused extends Error {
  /** @param {'invalid'|'taken'|'changed'|'gone'} reason */
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

/** One line of plain text: no control or invisible characters, single spaces, limited length. */
export function cleanLine(value, max) {
  if (typeof value !== 'string') return '';
  return [...value.toWellFormed().replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, max).join('').trim();
}

/** A whole number from a form ("1,500") or JSON (1500). Null when it isn't one in range. */
export function wholeNumber(value, min, max) {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.replace(/[,\s]/g, '') : '';
  const n = /^-?\d{1,12}$/.test(text) ? Number(text) : NaN;
  return n >= min && n <= max ? n : null;
}

// Dates are 'YYYY-MM-DD' text everywhere.
export const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
export const countNights = (a, z) => Math.round((Date.parse(z) - Date.parse(a)) / 864e5);
export const plural = n => n + (n === 1 ? ' night' : ' nights');
export const isDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && addDays(d, 0) === d;

/** The date in the villa's time zone. */
export const dateIn = (zone, seconds) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(seconds * 1000);

/** "Fri 25 Dec, 12:00" in the villa's time zone. */
export function timeIn(zone, seconds) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(seconds * 1000).map(x => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}
