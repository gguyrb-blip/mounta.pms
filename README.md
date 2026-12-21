# Mounta

Cloud PMS & self check-in for small stays: Airbnb hosts, hostels and boutique hotels.

## What is here

- `index.html`, `emblem.png`, `logo-light.png`: the marketing website, a static page. Vercel serves it from the repository root.
- `demo/`: the clickable demo of the whole system on sample data, served at `/demo/`.
- `clinic/`: the Mounta Cloud Clinic sales page and its demo.

AI Chat is sold as an add-on (marked "coming soon" on the site). The demo shows it at `/demo/#ai` (settings and conversations) and `/demo/#gv-ai` (what a guest sees). Its answers in the demo are scripted from the sample data; the real assistant is not built yet.

The Mounta program (admin, guest check-in, stay pass) will be added to this repository as a Next.js app, built from the SANN Hostel OS codebase with SANN-specific parts removed and support for many customers added.

## Deploy

Vercel deploys `main` to production on every push. Pull requests get their own preview link.

## Other projects in this repository

- `nown-hostel/`: NowN Hostel website and booking engine. Its own Vercel project (Root Directory `nown-hostel`), its own domain. See `nown-hostel/README.md`.
