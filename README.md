# Mounta

Cloud PMS & self check-in for small stays: Airbnb hosts, hostels and boutique hotels.

## What is here

- `index.html`, `emblem.png`, `logo-light.png`: the marketing website, a static page. Vercel serves it from the repository root.
- `demo/`: the clickable demo of the whole system on sample data, served at `/demo/`.
- `api/chat.js`: Mek, the chat assistant on the website. A Vercel function that answers with Claude. Set `ANTHROPIC_API_KEY` in the Vercel project's environment variables; until then the chat answers from the FAQ built into `index.html`.

The Mounta program (admin, guest check-in, stay pass) will be added to this repository as a Next.js app, built from the SANN Hostel OS codebase with SANN-specific parts removed and support for many customers added.

## Deploy

Vercel deploys `main` to production on every push. Pull requests get their own preview link.
