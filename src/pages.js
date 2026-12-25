import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL(`../views/${name}.html`, import.meta.url), 'utf8');
const footer = read('footer'); // The same line at the bottom of every page.
const pages = Object.fromEntries(['guest', 'home', 'login', 'main', 'message', 'owner']
  .map(name => [name, read(name).replace('</main>\n', '</main>\n' + footer)]));
const SIGNS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Takes views/<name>.html and fills in its {{marks}}. Everything goes in as text, never as HTML. */
export function fillPage(name, values, state) {
  const marks = { year: new Date().getFullYear(), ...values };
  return pages[name].replace(/\{\{(\w+)\}\}/g, (_, mark) => (mark === 'state'
    ? JSON.stringify(state ?? null).replaceAll('<', '\\u003c')
    : String(marks[mark] ?? '').replace(/[&<>"']/g, c => SIGNS[c])));
}
