'use strict';
for (const form of document.querySelectorAll('form')) {
  form.addEventListener('submit', e => {
    if (form.dataset.ask && !confirm(form.dataset.ask)) e.preventDefault();
  });
}

const state = JSON.parse(document.getElementById('state').textContent);
if (state.rooms.length) {
  const form = document.getElementById('block-form'), hint = document.getElementById('hint');
  let room = state.rooms[0].id, first = null, last = null;
  const calendar = makeCalendar({
    getState: () => state,
    status: d => taken(state, room, d)?.status ?? 'free',
    range: () => [first, last],
    onPick(d) {
      if (first && !last && d > first && isFree(state, room, first, d)) last = d;
      else if (!taken(state, room, d)) { first = d; last = null; }
      else { first = last = null; }
      draw(d);
    },
  });
  function draw(tapped) {
    drawChips(state.rooms, room, false, id => { room = id; first = last = null; draw(); });
    calendar.draw();
    form.hidden = !last;
    hint.hidden = !!last;
    hint.textContent = first ? `From ${D.weekday(first)}. Now tap the day it's free again.`
      : tapped ? `${D.weekday(tapped)} is already taken. Release that booking first.`
      : 'Tap the first day, then the day it\'s free again.';
    if (last) {
      form.elements.room.value = room;
      form.elements.in.value = first;
      form.elements.out.value = last;
      form.querySelector('button').textContent = `Block ${D.short(first)} to ${D.short(last)}, ${plural(D.nights(first, last))}`;
    }
  }
  draw();
}
