'use strict';
let state = JSON.parse(document.getElementById('state').textContent);
let room = state.rooms.length === 1 ? state.rooms[0].id : 0; // 0 = any room
let first = null, last = null, name = '', notice = '', done = null, sending = false;

const answer = document.getElementById('answer'), panel = document.getElementById('panel');
const money = n => state.currency + (/^[a-z]{2,}$/i.test(state.currency) ? ' ' : '') + n.toLocaleString('en-US');
const nightFree = d => state.rooms.some(r => !taken(state, r.id, d));

function status(day) {
  const found = (room ? [{ id: room }] : state.rooms).map(r => taken(state, r.id, day));
  if (found.includes(undefined)) return 'free';
  return found.some(b => b.status === 'held') ? 'held' : 'booked';
}
const calendar = makeCalendar({ getState: () => state, status, range: () => [first, last], onPick: pick });

function pick(day) {
  notice = '';
  done = null;
  if (first && !last && day > first) {
    const fits = state.rooms.filter(r => isFree(state, r.id, first, day));
    if (D.nights(first, day) > state.maxNights) {
      notice = `Stays can be up to ${plural(state.maxNights)}. Starting again from ${D.short(day)}.`;
    } else if (fits.length) {
      last = day;
      if (!fits.some(r => r.id === room)) room = fits.length === 1 ? fits[0].id : 0;
      return draw();
    } else if (nightFree(first)) {
      notice = `No room is free for all of ${D.short(first)} to ${D.short(day)}. Starting again from ${D.short(day)}.`;
    }
  }
  first = day;
  last = null;
  draw();
}

function draw() {
  drawChips(state.rooms, room, true, id => {
    room = id;
    if (last && id && !isFree(state, id, first, last)) last = null;
    draw();
  });
  calendar.draw();
  const [title, more, ...body] = done ? doneView() : last ? stayView() : first ? nightView() : startView();
  answer.replaceChildren(el('p', {}, title), ...(more ? [el('small', {}, more)] : []));
  panel.replaceChildren(...(notice ? [el('p', { className: 'say bad' }, notice)] : []), ...body);
  panel.hidden = !panel.childNodes.length;
}

const startView = () => ['Pick your dates', 'Tap a day to see if it\'s free.'];

// One night tapped: say at once whether it's free, room by room.
function nightView() {
  const free = state.rooms.filter(r => !taken(state, r.id, first));
  const list = el('ul', { className: 'rooms' }, ...state.rooms.map(r => {
    const b = taken(state, r.id, first);
    return el('li', { className: b ? 'no' : '' }, el('b', {}, r.name),
      el('span', {}, b ? (b.status === 'held' ? 'On hold' : 'Booked') : money(r.price) + ' a night'));
  }));
  if (free.length) {
    const some = state.rooms.length === 1 ? '' : free.length === state.rooms.length ? 'Every room is free. ' : `${free.length} of ${state.rooms.length} rooms. `;
    return [`Free on ${D.short(first)}`, some + 'Now tap the day you leave.', list];
  }
  const held = state.rooms.some(r => taken(state, r.id, first).status === 'held');
  let next = first;
  while (next < state.lastDay && !nightFree(next)) next = D.add(next, 1);
  const jump = nightFree(next) ? [el('button', { type: 'button', onclick: () => { pick(next); calendar.show(next); } }, `Next free night: ${D.weekday(next)}`)] : [];
  return [`Not free on ${D.short(first)}`, held ? 'On hold for another guest. It may open again within a day.' : 'Every room is booked that night.', ...jump, list];
}

// Both days tapped: choose a room, see the price, book.
function stayView() {
  const n = D.nights(first, last), chosen = state.rooms.find(r => r.id === room);
  const list = el('div', { className: 'rooms', role: 'radiogroup', 'aria-label': 'Room' }, ...state.rooms.map(r => {
    const ok = isFree(state, r.id, first, last);
    return el('label', { className: ok ? (r.id === room ? 'on' : '') : 'no' },
      el('input', { type: 'radio', name: 'room', checked: ok && r.id === room, disabled: !ok, onchange: () => { room = r.id; draw(); panel.querySelector('input:checked')?.focus(); } }),
      el('b', {}, r.name), el('span', {}, ok ? money(r.price * n) : 'Not free'));
  }));
  const title = `${D.short(first)} to ${D.short(last)}`, body = state.rooms.length > 1 ? [list] : [];
  if (!chosen) return [title, `${plural(n)}. Choose a room below.`, ...body];

  const total = chosen.price * n, deposit = Math.round(total * state.depositPct / 100);
  const input = el('input', { id: 'name', value: name, maxLength: 60, autocomplete: 'name', required: true, oninput: e => { name = e.target.value; } });
  const button = el('button', { className: 'go', disabled: sending }, sending ? 'Holding your dates…' : 'Book on WhatsApp');
  const form = el('form', { className: 'stack', onsubmit: e => { e.preventDefault(); send(total); } },
    el('p', { className: 'total' }, el('b', {}, money(total)), ` for ${plural(n)}`),
    el('p', {}, deposit ? `Pay ${money(deposit)} deposit to keep the dates. We hold them for ${state.holdHours} hours while you send it.` : `We hold the dates for ${state.holdHours} hours while we confirm.`),
    el('label', {}, 'Your name', input), button);
  return [title, `${plural(n)} in ${chosen.name}`, ...body, form];
}

function doneView() {
  return ['Your dates are on hold', `Until ${done.until}. Your reference is ${done.ref}.`,
    el('p', {}, 'Send us the WhatsApp message so we know it\'s you. Your dates are in it already.'),
    el('a', { className: 'go', href: done.link }, 'Open WhatsApp')];
}

// People come back from WhatsApp to this tab: keep showing the reference until the hold ends.
function restoreHold() {
  try {
    const kept = JSON.parse(sessionStorage.getItem('hold'));
    if (kept && kept.expires * 1000 > Date.now()) done = kept;
  } catch { /* Storage is off: start fresh. */ }
}
function keepHold({ ref, until, expires, link }) {
  try { sessionStorage.setItem('hold', JSON.stringify({ ref, until, expires, link })); } catch { /* Fine without. */ }
}

async function send(total) {
  if (sending) return;
  sending = true;
  notice = '';
  draw();
  try {
    const answered = await fetch('/api/hold', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room, in: first, out: last, name, total }),
    });
    const data = await answered.json();
    if (data.state) state = data.state;
    if (answered.ok) {
      done = data;
      keepHold(data);
      first = last = null;
    } else {
      notice = data.error;
      if (data.reason === 'taken') last = null;
      if (!state.rooms.some(r => r.id === room)) { room = 0; last = null; }
    }
  } catch {
    notice = 'No connection. Check your internet and try again.';
  }
  sending = false;
  draw();
  // Opening WhatsApp in this same tab works on every phone; pop-ups often get blocked.
  if (done) location.href = done.link;
  else panel.scrollIntoView({ block: 'nearest' });
}

// Coming back to the page after a while: other guests may have booked meanwhile.
async function refresh() {
  if (document.hidden || sending) return;
  try {
    const answered = await fetch('/api/state');
    if (!answered.ok) return;
    const fresh = await answered.json();
    if (sending || JSON.stringify(fresh) === JSON.stringify(state)) return;
    state = fresh;
    if (room && !state.rooms.some(r => r.id === room)) { room = 0; last = null; }
    if (first && first < state.today) first = last = null;
    if (last && !state.rooms.some(r => isFree(state, r.id, first, last))) {
      last = null;
      notice = 'Those dates have just been taken. Please choose others.';
    } else if (last && room && !isFree(state, room, first, last)) room = 0;
    draw();
  } catch { /* Offline: keep showing what we have. The booking itself is always checked again. */ }
}
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 60_000);
restoreHold();
draw();
