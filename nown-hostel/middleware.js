// Runs on Vercel before the home page is sent: puts in the room types of Mounta (menu
// Rooms and Beds: names, prices, texts, photos), and the title, description, share
// photo and Google code the hotel saved in Mounta (SEO menu) into <head>, so that
// Google, LINE and Facebook read them without running scripts. If Mounta is slow or
// has no room on sale, the page goes out as it is in the repository.
import { hasBlock, merge, onSale, withHead, withRooms } from './lib/seo.mjs';

const API = 'https://app.mounta.co/api/public/nown';
const RAW = 'x-nown-raw';

export const config = { runtime: 'nodejs', matcher: ['/', '/th'] };

// Send the page as it is. The header only tells, in the browser's tools, what happened here.
const asIs = (why) => new Response(null, { headers: { 'x-middleware-next': '1', 'x-nown-seo': why } });

export default async function middleware(request) {
  if (request.headers.get(RAW) || request.method !== 'GET') return;
  try {
    const signal = AbortSignal.timeout(1500);
    const [api, own, page] = await Promise.all([
      fetch(API, { signal }),
      fetch(API + '/seo', { signal }),
      fetch(request.url, { signal, headers: { [RAW]: '1', cookie: request.headers.get('cookie') || '' } }),
    ]);
    if (!api.ok || !page.ok) return asIs(`unavailable ${api.status} ${page.status}`);
    const rooms = onSale((await api.json()).room_types);
    const { seo } = own.ok ? await own.json() : { seo: null };
    const html = await page.text();
    if (!rooms.length || !hasBlock(html)) return asIs('no-rooms');
    const lang = new URL(request.url).pathname === '/th' ? 'th' : 'en';
    return new Response(withHead(withRooms(html, rooms, true), lang, merge(seo, rooms)), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate', 'x-nown-seo': seo ? 'mounta' : 'own' },
    });
  } catch (e) {
    return asIs('failed');
  }
}
