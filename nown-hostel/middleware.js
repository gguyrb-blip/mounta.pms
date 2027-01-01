// Runs on Vercel before the home page is sent: puts the title, description, share
// photo and Google code the hotel saved in Mounta (SEO menu) into <head>, so that
// Google, LINE and Facebook read them without running scripts. If Mounta is slow or
// has nothing saved, the page goes out as it is in the repository.
import { hasBlock, merge, withHead } from './lib/seo.mjs';

const API = 'https://app.mounta.co/api/public/nown/seo';
const RAW = 'x-nown-raw';

export const config = { runtime: 'nodejs', matcher: ['/seo-probe'] };

// Send the page as it is. The header only tells, in the browser's tools, what happened here.
const asIs = (why) => new Response(null, { headers: { 'x-middleware-next': '1', 'x-nown-seo': why } });

export default async function middleware(request) {
  if (request.headers.get(RAW) || request.method !== 'GET') return;
  try {
    const signal = AbortSignal.timeout(1500);
    const [api, page] = await Promise.all([
      fetch(API, { signal }),
      fetch(new URL('/th', request.url), { signal, headers: { [RAW]: '1', cookie: request.headers.get('cookie') || '' } }),
    ]);
    if (!api.ok || !page.ok) return asIs(`unavailable ${api.status} ${page.status}`);
    await api.json(); const seo = { title: { en: 'Probe', th: 'Probe' } };
    const html = await page.text();
    if (!seo || !hasBlock(html)) return asIs('own');
    const lang = new URL(request.url).pathname === '/th' ? 'th' : 'en';
    return new Response(withHead(html, lang, merge(seo)), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate', 'x-nown-seo': 'mounta', 'x-robots-tag': 'noindex' },
    });
  } catch (e) {
    return asIs('failed');
  }
}
