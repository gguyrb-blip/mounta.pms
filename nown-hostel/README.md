# NowN Hostel website and booking engine

Stay • Live • Enjoy. A static site (no build step) for NowN Hostel, kept separate from the Mounta site so it can be deployed as its own project on its own domain.

## Pages

- `index.html`: website (room types, live availability calendar, facilities, things to know, nearby). English and Thai, switch at the top right. Styles in `assets/css/home.css`, script in `assets/js/home.js`, page text in `assets/js/home-i18n.js`.
- The calendar reads free beds and rooms and nightly prices from the Mounta PMS public API (`apiBase` in `assets/js/config.js`). If it cannot load, guests can still pick dates and the booking page shows what is free.
- Places in the Nearby section are in `nearby` in `assets/js/config.js`.
- Booking: every Book button opens the real booking engine of Mounta PMS (`bookingUrl` in `assets/js/config.js`, now https://app.mounta.co/nownhostel), with the dates, guests and language the visitor chose. `book/` only forwards old links there.
- `policies.html`: booking terms, cancellation, house rules, privacy (draft).
- `404.html`: branded not found page.

## Inventory (15 units)

| Type | Units | Guests | Price / night |
|---|---|---|---|
| Bunk bed dorm | 12 beds | 1 per bed | 299 (confirmed) |
| Standard room, shared bathroom, 5 ft bed | 2 rooms | 2 | 490 (confirmed) |
| Standard room, private bathroom, 5 ft bed | 1 room | 2 | 690 (confirmed) |

All prices, inventory, address and contact details live in `assets/js/config.js`. Change them there only.

## Before launch

- Confirm check in and out times, facilities, cancellation policy.
- Fill the full street address (and its English spelling), phone, email, LINE in `config.js`. The map link already points to the owner's Google Maps pin.
- Replace the stock photos with real NowN photos (same file names in `assets/img/`, or update `config.js`). The current photos are free Unsplash photos of other properties; the second dorm photo even shows a sea view. Do not launch with them.
- To move the booking page to another address, change `bookingUrl` in `assets/js/config.js`, and the fallback link in `book/index.html`.
- Connect online payment (PromptPay QR and card). The QR shown today is a drawing, not a real payment code.

## Design

Built to the `landing-page-design` skill from github.com/elayadesign/ai-design-skills: Poppins (Noto Sans Thai for Thai glyphs), Tailwind type scale and named text styles, fixed spacing tokens, flat backgrounds, Phosphor icons, eased motion with reduced motion support, word by word tagline reveal. Colors come from the logo: ink `#222222`, orange `#F08019`, green `#5C9945`, grey `#6B6B6B`.

Logo files: `assets/img/logo-transparent.png` (full size, background removed), `logo.png`, `emblem.png`, `favicon.png`, `og.jpg`.

## Deploy on its own domain (Vercel)

1. Vercel, Add New Project, import this repository.
2. Set **Root Directory** to `nown-hostel`. No build command, no output directory.
3. Settings, Domains, add the NowN domain once it is bought.

## Photo credits

Free photos from Unsplash (Unsplash License, no attribution required), picked by the owner: `hero.jpg` and `room-private.jpg` (wooden floor bedroom), `room-shared.jpg` (wooden floor bedroom), `room-dorm.jpg` (wooden bunk beds), `room-dorm-2.jpg` (hostel dorm, Pondicherry), `room-shared-2.jpg`, `bathroom.jpg`, `hatyai.jpg` (Hat Yai street, Kelvin Zyteng). The old drawings (`*.svg` other than `icons.svg`) are kept as fallbacks.
