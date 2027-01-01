// {from} and {rooms} are filled from Mounta's Rooms and Beds.
// What search engines and link previews read in <head>. Used by tools/prerender.mjs
// (the texts below, baked into the pages) and by middleware.js (the texts the hotel
// typed in Mounta, SEO menu, put over them).
export const SITE = 'https://www.nownhostel.com';

export const DEFAULTS = {
  title: {
    en: 'NowN Hostel Hat Yai | Stay from {from} baht',
    th: 'NowN Hostel โฮสเทลหาดใหญ่ | เริ่มต้น {from} บาทต่อคืน',
  },
  description: {
    en: 'NowN Hostel, Hat Yai: a small hostel in the Thai Arkarn area. {rooms}. Book direct with no booking fee.',
    th: 'โฮสเทลเล็ก ๆ ย่านไทยอาคาร หาดใหญ่ {rooms} เช็กห้องว่างและจองตรงกับที่พัก ไม่มีค่าธรรมเนียมจอง',
  },
  image: SITE + '/assets/img/og.jpg',
  google: '',
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

const baht = (n) => Number(n).toLocaleString('en-US');
/** Room types as the public API of Mounta gives them: only those on sale. */
export const onSale = (list) => (Array.isArray(list) ? list : []).filter((r) => r && r.code && r.units > 0 && Number(r.base_price) > 0);
const lowest = (rooms) => Math.min(...rooms.map((r) => Number(r.base_price)));
const fillIn = (s, rooms, lang) => s
  .replace('{from}', () => baht(lowest(rooms)))
  .replace('{rooms}', () => rooms.map((r) => (lang === 'th' ? `${r.name.th || r.name.en} ${baht(r.base_price)} บาท` : `${r.name.en} (${baht(r.base_price)} baht)`)).join(', '));

/** Puts the room types into the page: prices in the texts and for Google, and, when live, the whole list for the scripts. */
export function withRooms(html, rooms, live) {
  const prices = rooms.map((r) => Number(r.base_price));
  const range = [...new Set([Math.min(...prices), Math.max(...prices)])].map((n) => '฿' + baht(n)).join('-');
  let h = html
    .replace(/(data-from="([^"]*)"[^>]*>)[^<]*/g, (m, open, tpl) => open + tpl.replace('{from}', baht(lowest(rooms))))
    .replace(/"priceRange":"[^"]*"/, () => `"priceRange":"${range}"`);
  if (live) {
    const json = JSON.stringify(rooms).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
    h = h.replace(/<!-- rooms -->[\s\S]*?<!-- \/rooms -->/, () => `<script>window.NOWN_LIVE = true; window.NOWN_ROOMS = ${json};</script>`);
  }
  return h;
}

/** The hotel's own texts where it has any, ours where it has none. */
export function merge(own, rooms) {
  const o = own || {};
  const one = (k, l) => text(o[k] && o[k][l]) || fillIn(DEFAULTS[k][l], rooms, l);
  const two = (k) => ({ en: one(k, 'en'), th: one(k, 'th') });
  return {
    title: two('title'),
    description: two('description'),
    image: /^https:\/\/[^\s"<>]+$/.test(text(o.image)) ? text(o.image) : DEFAULTS.image,
    google: /^[\w-]{20,100}$/.test(text(o.google)) ? text(o.google) : '',
  };
}

export function headTags(lang, seo) {
  const url = lang === 'th' ? SITE + '/th' : SITE + '/';
  const title = esc(seo.title[lang]), description = esc(seo.description[lang]), image = esc(seo.image);
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}">`,
    `<link rel="canonical" href="${url}">`,
    `<link rel="alternate" hreflang="en" href="${SITE}/">`,
    `<link rel="alternate" hreflang="th" href="${SITE}/th">`,
    `<link rel="alternate" hreflang="x-default" href="${SITE}/">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="NowN Hostel">`,
    `<meta property="og:locale" content="${lang === 'th' ? 'th_TH' : 'en_GB'}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:image" content="${image}">`,
    ...(seo.image === DEFAULTS.image ? ['<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">'] : []),
    `<meta name="twitter:card" content="summary_large_image">`,
    ...(seo.google ? [`<meta name="google-site-verification" content="${esc(seo.google)}">`] : []),
  ].join('\n');
}

const BLOCK = /<!-- seo -->[\s\S]*?<!-- \/seo -->/;
/** The page with its <!-- seo --> block written again. */
export const withHead = (html, lang, seo) => html.replace(BLOCK, () => `<!-- seo -->\n${headTags(lang, seo)}\n<!-- /seo -->`);
export const hasBlock = (html) => BLOCK.test(html);
