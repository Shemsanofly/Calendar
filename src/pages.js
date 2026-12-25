import { readFileSync } from 'node:fs';

const pages = Object.fromEntries(['guest', 'home', 'login', 'main', 'message', 'owner']
  .map(name => [name, readFileSync(new URL(`../views/${name}.html`, import.meta.url), 'utf8')]));
const SIGNS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Takes views/<name>.html and fills in its {{marks}}. Everything goes in as text, never as HTML. */
export function fillPage(name, values, state) {
  return pages[name].replace(/\{\{(\w+)\}\}/g, (_, mark) => (mark === 'state'
    ? JSON.stringify(state ?? null).replaceAll('<', '\\u003c')
    : String(values[mark] ?? '').replace(/[&<>"']/g, c => SIGNS[c])));
}
