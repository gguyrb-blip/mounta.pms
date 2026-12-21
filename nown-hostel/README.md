# NowN Hostel website and booking engine

Stay • Live • Enjoy. A static site (no build step) for NowN Hostel, kept separate from the Mounta site so it can be deployed as its own project on its own domain.

## Pages

- `index.html`: website (rooms, facilities, location, FAQ). English and Thai, switch at the top right.
- `book/`: booking engine. Dates and rooms, guest details, payment, confirmation.
- `policies.html`: booking terms, cancellation, house rules, privacy (draft).
- `404.html`: branded not found page.

## Inventory (15 units)

| Type | Units | Guests | Price / night |
|---|---|---|---|
| Bunk bed dorm | 12 beds | 1 per bed | 299 (confirmed) |
| Standard room, shared bathroom, 5 ft bed | 2 rooms | 2 | 590 (sample, to confirm) |
| Standard room, private bathroom, 5 ft bed | 1 room | 2 | 790 (sample, to confirm) |

All prices, inventory, address and contact details live in `assets/js/config.js`. Change them there only.

## Before launch

- Confirm prices of the two standard room types, check in and out times, facilities, cancellation policy.
- Fill address, phone, email, LINE in `config.js`, and add a Google Maps embed in the Location section.
- Replace the mockup illustrations in `assets/img/*.svg` with real photos (keep the file names or update `config.js`).
- Connect the booking engine to the PMS: replace `availability()` and the save step in `assets/js/book.js` with API calls. Today availability is simulated and bookings are saved only in the visitor's browser.
- Connect online payment (PromptPay QR and card). The QR shown today is a drawing, not a real payment code.

## Design

Built to the `landing-page-design` skill from github.com/elayadesign/ai-design-skills: Poppins (Noto Sans Thai for Thai glyphs), Tailwind type scale and named text styles, fixed spacing tokens, flat backgrounds, Phosphor icons, eased motion with reduced motion support, word by word tagline reveal. Colors come from the logo: ink `#222222`, orange `#F08019`, green `#5C9945`, grey `#6B6B6B`.

Logo files: `assets/img/logo-transparent.png` (full size, background removed), `logo.png`, `emblem.png`, `favicon.png`, `og.jpg`.

## Deploy on its own domain (Vercel)

1. Vercel, Add New Project, import this repository.
2. Set **Root Directory** to `nown-hostel`. No build command, no output directory.
3. Settings, Domains, add the NowN domain once it is bought.
