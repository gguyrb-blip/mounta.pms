// What search engines and link previews read in <head>. Used by tools/prerender.mjs
// (the texts below, baked into the pages) and by middleware.js (the texts the hotel
// typed in Mounta, SEO menu, put over them).
export const SITE = 'https://www.nownhostel.com';

export const DEFAULTS = {
  title: {
    en: 'NowN Hostel Hat Yai | Dorm beds from 299 baht',
    th: 'NowN Hostel โฮสเทลหาดใหญ่ | เตียงดอร์ม 299 บาท',
  },
  description: {
    en: 'NowN Hostel, Hat Yai: a small hostel in the Thai Arkarn area. Dorm beds from 299 baht a night and double rooms from 499 baht. Book direct with no booking fee.',
    th: 'โฮสเทลเล็ก ๆ ย่านไทยอาคาร หาดใหญ่ เตียงดอร์ม 299 บาท ห้องเตียงใหญ่ 499 บาทต่อคืน เช็กห้องว่างและจองตรงกับที่พัก ไม่มีค่าธรรมเนียมจอง',
  },
  image: SITE + '/assets/img/og.jpg',
  google: '',
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** The hotel's own texts where it has any, ours where it has none. */
export function merge(own) {
  const o = own || {};
  const two = (k) => ({ en: text(o[k] && o[k].en) || DEFAULTS[k].en, th: text(o[k] && o[k].th) || DEFAULTS[k].th });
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
