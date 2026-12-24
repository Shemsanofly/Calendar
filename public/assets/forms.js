'use strict';
// Shared by the pages behind a login.

// The bar at the top that says how the last action went.
function say(text, bad) {
  const bar = document.getElementById('say');
  bar.hidden = !text;
  bar.className = 'say' + (bad ? ' bad' : '');
  bar.setAttribute('role', bad ? 'alert' : 'status');
  bar.textContent = text ?? '';
  if (text) bar.scrollIntoView({ block: 'nearest' });
}

// Does one thing on the server, then shows the result. onState gets the fresh page data.
let busy = false;
async function act(action, data, onState) {
  if (busy) return false;
  busy = true;
  document.body.classList.add('busy');
  const r = await ask('/admin/api/' + action, data);
  busy = false;
  document.body.classList.remove('busy');
  if (r.status === 401) { location.reload(); return false; }
  if (r.state) onState?.(r.state);
  say(r.ok ? r.say : r.error, !r.ok);
  return r.ok;
}

// When this form is sent, call run with what was typed.
function onSend(form, run) {
  form.addEventListener('submit', e => {
    e.preventDefault();
    run(Object.fromEntries(new FormData(form)), form);
  });
}

document.getElementById('logout')?.addEventListener('click', async () => {
  if (await act('logout', {})) location.reload();
});
