// Adds a sample villa to the system running on your computer.
// First start it with "npm start", then run "npm run demo" in a second window.
const at = process.argv[2] ?? 'http://localhost:8787';

async function ask(path, json, cookie = '') {
  const r = await fetch(at + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(json) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return { ...data, cookie: r.headers.get('set-cookie')?.split(';')[0] };
}

try {
  const main = await ask('/admin/api/login', { password: 'demo-main-password' });
  await ask('/admin/api/villa', { name: 'Bahari Villas', slug: 'bahari', phone: '255712345678', password: 'demo-owner' }, main.cookie);
  const { cookie } = await ask('/bahari/admin/api/login', { password: 'demo-owner' });
  const act = (action, data) => ask('/bahari/admin/api/' + action, data, cookie);
  await act('settings', { name: 'Bahari Villas', place: 'Paje, Zanzibar', phone: '255712345678', currency: '$', deposit_pct: 30 });
  let state;
  for (const [name, price] of [['Garden room', 60], ['Sea view', 120], ['Family villa', 200]]) ({ state } = await act('room', { name, price }));
  const [garden, sea, family] = state.calendar.rooms.map(r => r.id);
  const day = n => new Date(Date.parse(state.calendar.today) + n * 864e5).toISOString().slice(0, 10);
  const hold = (room, a, z, name) => ask('/bahari/api/hold', { room, in: day(a), out: day(z), name });
  await hold(garden, 2, 5, 'Sample guest');
  ({ state } = await act('block', { room: family, in: day(3), out: day(6), note: 'Repairs' }));
  await act('confirm', { id: state.upcoming.find(b => b.guest === 'Sample guest').id });
  await hold(sea, 4, 8, 'Asha');
  console.log(`Sample villa added.

Guest page:  ${at}/bahari
Owner page:  ${at}/bahari/admin   (password: demo-owner)
Your page:   ${at}/admin          (password: demo-main-password)`);
} catch (e) {
  console.error(e.cause ? `Nothing is running at ${at}. Start it first with: npm start` : e.message);
  process.exitCode = 1;
}
