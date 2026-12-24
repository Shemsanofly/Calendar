'use strict';
let state = pageState();
const update = fresh => { state = fresh; draw(); };

// Around the short address: "bahari.yourdomain.com", or "yoursite.workers.dev/bahari" before there is a domain.
function around(root) {
  root.querySelector('.before').textContent = state.mainDomain ? '' : state.host + '/';
  root.querySelector('.after').textContent = state.mainDomain ? '.' + state.mainDomain : '';
}

function draw() {
  document.getElementById('none').hidden = state.villas.length > 0;
  const open = new Set([...document.querySelectorAll('#villas details[open]')].map(d => d.dataset.id));
  document.getElementById('villas').replaceChildren(...state.villas.map(v => {
    const address = el('form', { className: 'stack' },
      el('label', {}, 'Short address', el('span', { className: 'suffix' }, el('span', { className: 'before' }), el('input', { name: 'slug', value: v.slug, autocapitalize: 'none', required: true }), el('span', { className: 'after' }))),
      el('label', {}, 'Its own domain, if it has one', el('input', { name: 'domain', value: v.domain ?? '', autocapitalize: 'none', placeholder: 'baharivillas.com' })),
      el('button', {}, 'Save address'));
    around(address);
    onSend(address, data => act('address', { ...data, id: v.id }, update));
    const password = el('form', { className: 'stack' },
      el('label', {}, 'New password for the owner', el('input', { name: 'new', minLength: 8, autocomplete: 'off', autocapitalize: 'none', required: true })),
      el('button', {}, 'Set password'));
    onSend(password, data => act('password', { ...data, id: v.id }, update));
    const box = el('details', { className: 'fold', open: open.has(String(v.id)) },
      el('summary', {}, el('b', {}, v.name), el('span', {}, v.address)),
      el('p', {}, el('a', { href: '//' + v.address + port(v) }, 'Guest page'), ' and ', el('a', { href: '//' + v.address + port(v) + '/admin' }, 'owner page')),
      address, password);
    box.dataset.id = v.id;
    return box;
  }));
}
// On your own computer the address needs its port, for example localhost:8787.
const port = v => (location.port && !v.address.includes('/') ? ':' + location.port : '');

const add = document.getElementById('new-villa');
around(add);
onSend(add, async data => { if (await act('villa', data, update)) add.reset(); });
draw();
