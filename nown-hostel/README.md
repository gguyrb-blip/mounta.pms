# NowN Hostel website and booking engine

Stay • Live • Enjoy. A static site (no build step on Vercel) for NowN Hostel, kept separate from the Mounta site so it can be deployed as its own project on its own domain.

## Pages

- `index.html`: website (dates on the first screen, room cards with photo arrows, live availability calendar, door code steps, nearby places, photos, postcard contact, questions). English and Thai. Styles in `assets/css/home.css`, script in `assets/js/home.js`, page text in `assets/js/home-i18n.js`, drawings made for NowN in `assets/img/spots.svg`.
- The calendar reads free beds and rooms and nightly prices from the Mounta PMS public API (`apiBase` in `assets/js/config.js`). If it cannot load, guests can still pick dates and the booking page shows what is free.
- Places in the Nearby section are in `nearby` in `assets/js/config.js`.
- Booking: every Book button opens the real booking engine of Mounta PMS (`bookingUrl` in `assets/js/config.js`, now https://app.mounta.co/nownhostel), with the dates, guests and language the visitor chose. `book/` only forwards old links there.
- `th.html`: the same home page in Thai, at `/th`. Made by `node tools/prerender.mjs`; do not edit it by hand.
- `policies.html`: booking terms, cancellation, house rules, privacy (draft).
- `404.html`: branded not found page.

## Room types

| Type | Mounta code | Guests | Price / night |
|---|---|---|---|
| Bed in Mixed Dormitory Room | `dorm` | 1 per bed | 299 |
| Double Room with Shared Bathroom, 5 ft bed | `standard-shared` | 2 | 499 |

All prices, inventory, address and contact details live in `assets/js/config.js`. Change them there only.

## Search engines (SEO)

- After any change to `index.html`, `config.js`, `i18n.js`, `home-i18n.js` or `lib/seo.mjs`, run `node tools/prerender.mjs`. It writes the words into `index.html` (English) and `th.html` (Thai), so they can be read without running scripts.
- Title, description and share photo: `lib/seo.mjs`. Share photo: `assets/img/og.jpg` (1200 x 630).
- `middleware.js` (Vercel) puts the texts the hotel saves in Mounta, SEO menu, over those of `lib/seo.mjs` when the page is opened. With nothing saved, or Mounta out of reach, the page goes out as it is. The `x-nown-seo` response header says which: `mounta`, `own`, `unavailable` or `failed`. It runs in Vercel's Node.js runtime and needs `package.json` (`type: module`); without that Vercel turns it into CommonJS and the home page answers 500. Try changes on a test address first (another path in `matcher`).
- `sitemap.xml` and `robots.txt` list the pages for search engines. Add a new page to the sitemap.

## Before launch

- Confirm check in and out times, facilities, cancellation policy.
- Fill the full street address (and its English spelling), phone, email, LINE in `config.js`. The map link already points to the owner's Google Maps pin.
- To move the booking page to another address, change `bookingUrl` in `assets/js/config.js`, and the fallback link in `book/index.html`.
- Connect online payment (PromptPay QR and card). The QR shown today is a drawing, not a real payment code.

## Design

Home page: a cheerful picture book of Hat Yai. Wavy colour bands, tilted photos in white frames, round stickers and own drawings. Fredoka (Mitr for Thai) for headings, Nunito Sans and Anuphan for text, colours from the logo. A link in the footer stops the moving parts. `policies.html` and `404.html` still use the older `site.css` (Poppins).

Logo files: `assets/img/logo-transparent.png` (full size, background removed), `logo.png`, `emblem.png`, `favicon.png`, `og.jpg`.

## Deploy on its own domain (Vercel)

1. Vercel, Add New Project, import this repository.
2. Set **Root Directory** to `nown-hostel`. No build command, no output directory.
3. Settings, Domains, add the NowN domain once it is bought.

## Photo credits

`room-dorm.jpg`, `room-double.jpg`, `bathroom.jpg`, `reception.jpg`, `lobby.jpg` and `front.jpg` were supplied by the owner. The old drawings (`*.svg` other than `icons.svg` and `spots.svg`) are kept as fallbacks.
