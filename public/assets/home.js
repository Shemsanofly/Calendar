'use strict';
// The sample calendar on the welcome page. Nothing here is saved or sent.
const state = pageState(), PRICE = 120, DEPOSIT = 30;
const start = D.add(state.today.slice(0, 8) + '01', 32).slice(0, 8) + '01'; // The 1st of next month.
const others = [{ in: D.add(start, 4), out: D.add(start, 7), status: 'booked' }, { in: D.add(start, 19), out: D.add(start, 21), status: 'held' }];
let step = 'pick', first = null, last = null, notice = '', mine = null;

const panel = document.getElementById('panel');
const stays = () => (mine ? [...others, mine] : others);
const status = day => stays().find(b => day >= b.in && day < b.out)?.status ?? 'free';
const calendar = makeCalendar({ getState: () => state, status, range: () => [first, last], onPick: pick });

function pick(day) {
  if (step !== 'pick') { step = 'pick'; mine = first = last = null; }
  notice = '';
  const whole = first && !last && day > first;
  if (whole && !stays().some(b => b.in < day && b.out > first)) last = day;
  else if (whole) { notice = 'Some of those nights are taken. Pick others.'; first = null; }
  else if (status(day) !== 'free') { notice = `${D.short(day)} is ${status(day) === 'held' ? 'on hold for another guest' : 'booked'}. Tap another night.`; first = last = null; }
  else { first = day; last = null; }
  draw();
}

function go(next) {
  step = next;
  if (next === 'held') { mine = { in: first, out: last, status: 'held' }; first = last = null; }
  if (next === 'booked') mine.status = 'booked';
  if (next === 'open' || next === 'pick') mine = null;
  draw();
  const title = panel.querySelector('h2');
  title.focus({ preventScroll: true });
  if (panel.getBoundingClientRect().top > innerHeight * .6) panel.scrollIntoView({ block: 'center' });
}
const button = (text, next, main) => el('button', { type: 'button', className: main ? 'go' : '', onclick: () => go(next) }, text);
const text = t => el('p', {}, t);

function draw() {
  calendar.draw();
  const [title, ...body] = views[step]();
  panel.replaceChildren(el('h2', { tabIndex: -1 }, title), ...body);
}

const steps = () => el('ol', { className: 'steps' },
  el('li', {}, el('b', {}, 'The guest picks nights'), ' and taps Book on WhatsApp.'),
  el('li', {}, el('b', {}, 'The nights go on hold'), ` for ${state.holdHours} hours, and you get the message.`),
  el('li', {}, el('b', {}, 'The deposit arrives'), ' and you tap one button. If it never comes, the nights open again.'));

const views = {
  pick() {
    if (notice) return ['Try another night', text(notice)];
    if (!first) return ['Try it as a guest', text('Tap the night you arrive. Yellow and grey nights are taken. This is what happens next:'), steps()];
    if (!last) return [`Arriving ${D.weekday(first)}`, text('Now tap the day you leave.')];
    const n = D.nights(first, last), total = PRICE * n;
    return [`${plural(n)}, ${showMoney('$', total)}`, text(`${D.short(first)} to ${D.short(last)} is free. The guest taps this button:`), button('Book on WhatsApp', 'held', true)];
  },
  held() {
    const n = D.nights(mine.in, mine.out), total = PRICE * n;
    return ['Now you are the owner', text('This message arrives on your WhatsApp:'),
      el('p', { className: 'bubble' }, `Hi, I'm Asha. I'd like to book ${D.short(mine.in)} to ${D.short(mine.out)} (${plural(n)}), total ${showMoney('$', total)}. I'll send the ${showMoney('$', Math.round(total * DEPOSIT / 100))} deposit.`),
      text(`The nights turned yellow. They're on hold for ${state.holdHours} hours, so nobody else can take them. Did the deposit arrive?`),
      el('div', { className: 'actions' }, button('Deposit received', 'booked', true), button('No deposit came', 'open'))];
  },
  booked: () => ['Booked', text('The nights are grey now and stay closed for everyone else. You tapped one button.'), button('Try again', 'pick')],
  open: () => ['Free again', text(`After ${state.holdHours} hours without a deposit, the nights open by themselves. You did nothing.`), button('Try again', 'pick')],
};
draw();
calendar.show(start);
