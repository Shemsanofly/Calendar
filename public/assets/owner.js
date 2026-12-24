'use strict';
let state = pageState(), room = null, first = null, last = null, tapped = null;
const $ = id => document.getElementById(id);
const money = n => showMoney(state.villa.currency, n);
const when = b => `${D.weekday(b.in)} to ${D.weekday(b.out)} ${b.out.slice(0, 4)}, ${plural(D.nights(b.in, b.out))}`;
const update = fresh => { state = fresh; draw(); };
const run = (action, data) => act(action, data, update);

// ---- Bookings ----

const lines = (...parts) => el('p', {}, ...parts.flatMap((p, i) => (i ? [el('br'), ...[p].flat()] : [p].flat())));
const button = (label, onclick, className = '') => el('button', { type: 'button', className, onclick }, label);
function release(b, label = 'Release dates') {
  return button(label, () => {
    if (label !== 'Release dates' || confirm(`Release ${when(b)} (${b.guest})? Other guests can then book these dates.`)) run('release', { id: b.id });
  });
}
const received = (b, className) => button(b.deposit > 0 ? 'Deposit received' : 'Confirm booking', () => run('confirm', { id: b.id }), className);

const heldCard = b => el('article', { className: 'booking held' }, el('h3', {}, b.guest),
  lines(`${b.room}, ref ${b.ref}`, when(b)),
  lines(b.deposit > 0 ? [el('b', {}, money(b.deposit) + ' deposit'), ` of ${money(b.total)}`] : [el('b', {}, money(b.total)), ' total'], `Opens again ${b.until}`),
  el('div', { className: 'actions' }, received(b, 'go'), release(b)));

const firmCard = b => el('article', { className: 'booking' }, el('h3', {}, b.guest),
  lines(b.status === 'booked' ? `${b.room}, ref ${b.ref}` : `${b.room}, blocked by you`, when(b)),
  ...(b.status === 'booked' ? [el('p', {}, money(b.total) + ' total' + (b.deposit > 0 ? `, ${money(b.total - b.deposit)} left to pay` : ''))] : []),
  el('div', {}, release(b)));

const expiredCard = b => el('article', { className: 'booking' }, el('h3', {}, b.guest),
  lines(`${b.room}, ref ${b.ref}`, when(b)),
  el('div', { className: 'actions' }, received(b), release(b, 'Remove from list')));

function fillList(id, bookings, card, none) {
  $(id).replaceChildren(...(bookings.length ? bookings.map(card) : [el('p', {}, none)]));
}

// ---- Calendar for blocking dates ----

const calendar = makeCalendar({
  getState: () => state.calendar,
  status: d => taken(state.calendar, room, d)?.status ?? 'free',
  range: () => [first, last],
  onPick(d) {
    tapped = d;
    if (first && !last && d > first && isFree(state.calendar, room, first, d)) last = d;
    else if (!taken(state.calendar, room, d)) { first = d; last = null; }
    else first = last = null;
    drawCalendar();
  },
});

function drawCalendar() {
  const { rooms } = state.calendar;
  if (!rooms.some(r => r.id === room)) { room = rooms[0].id; first = last = null; }
  if (last && !isFree(state.calendar, room, first, last)) first = last = tapped = null;
  drawChips(rooms, room, false, id => { room = id; first = last = tapped = null; drawCalendar(); });
  calendar.draw();
  $('block').hidden = !last;
  $('hint').hidden = !!last;
  $('hint').textContent = first ? `From ${D.weekday(first)}. Now tap the day it's free again.`
    : tapped && taken(state.calendar, room, tapped) ? `${D.weekday(tapped)} is already taken. Release that booking first.`
    : "Tap the first day, then the day it's free again.";
  if (last) $('block').querySelector('button').textContent = `Block ${D.short(first)} to ${D.short(last)}, ${plural(D.nights(first, last))}`;
}
onSend($('block'), async (data, form) => {
  if (await run('block', { ...data, room, in: first, out: last })) {
    form.reset();
    first = last = tapped = null;
    drawCalendar();
  }
});

// ---- Rooms, details, password ----

function roomRow(r) {
  const form = el('form', {},
    el('label', {}, 'Room', el('input', { name: 'name', value: r.name, maxLength: 40, required: true })),
    el('label', {}, `Night (${state.villa.currency})`, el('input', { name: 'price', value: r.price, inputMode: 'numeric', required: true })),
    el('button', {}, 'Save'));
  onSend(form, async data => { if (await run('room', { ...data, id: r.id })) drawSettings(); });
  const remove = button('Remove', async () => {
    if (confirm(`Remove ${r.name}? Guests will no longer see it.`) && await run('room-remove', { id: r.id })) drawSettings();
  }, 'plain remove');
  remove.setAttribute('aria-label', `Remove ${r.name}`);
  return el('div', { className: 'room-row' }, form, ...(state.calendar.rooms.length > 1 ? [remove] : []));
}
onSend($('new-room'), async (data, form) => { if (await run('room', data)) { form.reset(); drawSettings(); } });
onSend($('settings'), async data => { if (await run('settings', data)) drawSettings(); });
onSend($('password'), async (data, form) => { if (await run('password', data)) form.reset(); });

// Only after a change is saved, so nobody's half-typed text disappears.
function drawSettings() {
  $('room-list').replaceChildren(...state.calendar.rooms.map(roomRow));
  document.querySelector('#new-room .currency').textContent = state.villa.currency;
  for (const [k, v] of Object.entries(state.villa)) $('settings').elements[k].value = v;
}

function draw() {
  const some = state.calendar.rooms.length > 0;
  $('villa-name').textContent = state.villa.name;
  $('no-rooms').hidden = some;
  $('bookings').hidden = !some;
  fillList('held', state.upcoming.filter(b => b.status === 'held'), heldCard, 'No requests waiting. New ones show up here.');
  fillList('firm', state.upcoming.filter(b => b.status !== 'held'), firmCard, 'Nothing booked yet.');
  $('expired-section').hidden = !state.expired.length;
  fillList('expired', state.expired, expiredCard, '');
  if (some) drawCalendar();
}

// New requests show up by themselves.
async function refresh() {
  if (document.hidden || busy) return;
  const r = await ask('/admin/api/state');
  if (r.status === 401) location.reload();
  else if (r.ok && !busy && JSON.stringify(r.state) !== JSON.stringify(state)) update(r.state);
}
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 5 * 60_000);
$('guest-link').href = base + '/';
draw();
drawSettings();
