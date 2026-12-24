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

// Which booking covers this night in this room?
const taken = (state, room, day) => state.busy.find(b => b.room === room && day >= b.in && day < b.out);
// Is the room free for every night from a up to z?
const isFree = (state, room, a, z) => !state.busy.some(b => b.room === room && b.in < z && b.out > a);

// The month grid. status(day) is 'free', 'held' or 'booked'; range() is [first, last].
function makeCalendar({ getState, status, range, onPick }) {
  const $ = id => document.getElementById(id);
  let month = getState().today.slice(0, 7);
  const move = n => { month = D.add(month + '-15', n * 30).slice(0, 7); draw(); };
  const words = { free: 'free', held: 'on hold', booked: 'booked' };

  function draw() {
    const { today, lastDay } = getState(), [a, z] = range();
    const focused = document.activeElement?.dataset?.day;
    $('month').textContent = D.show(month + '-01', { month: 'long', year: 'numeric' });
    $('prev').disabled = month <= today.slice(0, 7);
    $('next').disabled = month >= lastDay.slice(0, 7);
    const days = $('days');
    days.replaceChildren();
    const first = month + '-01', lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;
    for (let d = first; d.startsWith(month); d = D.add(d, 1)) {
      const off = d < today || d > lastDay, s = off ? 'off' : status(d);
      const cls = [s];
      if (a && z && d >= a && d <= z) cls.push('in', d === a ? 'start' : d === z ? 'end' : 'mid');
      else if (d === a) cls.push('only');
      const b = el('button', { type: 'button', className: cls.join(' '), disabled: off, onclick: () => onPick(d) }, el('span', {}, String(+d.slice(8))));
      b.dataset.day = d;
      b.setAttribute('aria-label', D.show(d, { weekday: 'long', day: 'numeric', month: 'long' }) + (off ? '' : ', ' + words[s]));
      b.setAttribute('aria-pressed', String(cls.includes('in') || cls.includes('only')));
      if (d === today) b.setAttribute('aria-current', 'date');
      if (d === first) b.style.gridColumnStart = lead + 1;
      days.append(b);
      if (d === focused) b.focus({ preventScroll: true });
    }
  }
  $('prev').onclick = () => move(-1);
  $('next').onclick = () => move(1);
  return { draw, show(day) { month = day.slice(0, 7); draw(); } };
}

// Room buttons above the calendar. "0" stands for all rooms.
function drawChips(rooms, current, all, onPick) {
  const box = document.getElementById('rooms');
  box.hidden = rooms.length < 2;
  box.replaceChildren(...(all ? [{ id: 0, name: 'All rooms' }] : []).concat(rooms).map(r => el('button',
    { type: 'button', className: r.id === current ? 'on' : '', 'aria-pressed': String(r.id === current), onclick: () => onPick(r.id) }, r.name)));
}
