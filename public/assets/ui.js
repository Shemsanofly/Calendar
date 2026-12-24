'use strict';
// Dates are 'YYYY-MM-DD' text everywhere, so a visitor's time zone can't shift them.
const D = {
  add(day, n) {
    const d = new Date(day + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  },
  nights: (a, z) => Math.round((Date.parse(z) - Date.parse(a)) / 864e5),
  show: (day, options) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', ...options }),
  short: day => D.show(day, { day: 'numeric', month: 'short' }),
  weekday: day => D.show(day, { weekday: 'short', day: 'numeric', month: 'short' }),
};
const plural = n => n + (n === 1 ? ' night' : ' nights');

// Makes an element. Text always goes in as text, never as HTML.
function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in e && !k.startsWith('aria')) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...children);
  return e;
}

// The page's own data, put in by the server, and where this villa lives ('' or '/bahari').
const pageState = () => JSON.parse(document.getElementById('state').textContent);
const base = document.documentElement.dataset.base;

function showMoney(currency, n) {
  return currency + (currency.length > 1 ? ' ' : '') + n.toLocaleString('en-US');
}

// Sends one request and always comes back with { ok, status, ...answer }.
async function ask(path, data) {
  try {
    const r = await fetch(base + path, data && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return { ...await r.json(), ok: r.ok, status: r.status };
  } catch {
    return { ok: false, status: 0, error: 'No connection. Check your internet and try again.' };
  }
}

// Which booking covers this night in this room?
const taken = (state, room, day) => state.busy.find(b => b.room === room && day >= b.in && day < b.out);
// Is the room free for every night from a up to z?
const isFree = (state, room, a, z) => !state.busy.some(b => b.room === room && b.in < z && b.out > a);
