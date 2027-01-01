// Writes the words into the pages, so search engines can read them without running
// scripts: index.html in English, and th.html (the same page in Thai, at /th).
// Run after changing index.html, config.js, i18n.js, home-i18n.js or lib/seo.mjs:
//   node tools/prerender.mjs
// It also renews assets/js/rooms.js, the spare copy of Mounta's room types.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { merge, onSale, withHead, withRooms } from '../lib/seo.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => readFileSync(root + f, 'utf8');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function texts(lang) {
  const win = {};
  const box = vm.createContext({
    window: win, URL, navigator: { language: lang }, localStorage: { getItem: () => lang, setItem() {} }, location: { pathname: '/' }, CustomEvent: class {},
    document: { documentElement: { dataset: {}, classList: { remove() {} } }, addEventListener() {}, querySelectorAll: () => [], dispatchEvent() {} },
  });
  for (const f of ['rooms', 'config', 'i18n', 'home-i18n']) vm.runInContext(read(`assets/js/${f}.js`), box);
  return { t: win.I18N.t, C: win.NOWN, L: win.I18N.L };
}

const res = await fetch('https://app.mounta.co/api/public/nown');
if (!res.ok) throw new Error(`Mounta answered ${res.status}`);
const rooms = onSale((await res.json()).room_types);
if (!rooms.length) throw new Error('Mounta has no room type on sale');
writeFileSync(root + 'assets/js/rooms.js', `// Written by tools/prerender.mjs. Edit the rooms in Mounta, menu Rooms and Beds, not here.\nwindow.NOWN_ROOMS = ${JSON.stringify(rooms, null, 1)};\n`);

const source = read('index.html').replace(/ data-from="[^"]*"/g, '');
for (const [lang, file] of [['en', 'index.html'], ['th', 'th.html']]) {
  const { t, C, L } = texts(lang);
  let h = source;
  const fill = (attr, value) => { h = h.replace(new RegExp(`(<(\\w+)[^>]*\\s${attr}="([\\w.]+)"[^>]*>)[^<]*(</\\2>)`, 'g'), (m, open, tag, key, close) => open + esc(value(key)) + close); };
  fill('data-i18n', t);
  // Texts with the lowest price keep their pattern, so middleware.js can renew the price.
  h = h.replace(/data-i18n="(h\.hero\.sub)"/g, (m, k) => `${m} data-from="${esc(t(k, { from: '{from}' }))}"`);
  fill('data-cfg', (k) => (typeof C[k] === 'object' ? L(C[k]) : C[k]));
  h = h.replace(/alt="[^"]*" data-i18n-alt="([\w.]+)"/g, (m, k) => `alt="${esc(t(k)).replace(/"/g, '&quot;')}" data-i18n-alt="${k}"`);
  h = h.replace(/<html lang="\w+"[^>]*>/, `<html lang="${lang}" data-page="${lang}">`);
  writeFileSync(root + file, withHead(withRooms(h, rooms, false), lang, merge(null, rooms)));
}
