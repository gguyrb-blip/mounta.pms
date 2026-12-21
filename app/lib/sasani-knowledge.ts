import { BRAND_NAME, HOTEL_CONTACT_LINE, HOTEL_INSTAGRAM, HOTEL_LINE, SITE_HOST } from '@/lib/brand'
// lib/sasani-knowledge — what SANN has already published, for Sasani to answer
// from: the website's FAQ and "nearby" list (sannproject src/lib/site-data.ts)
// and each place's house rules (lib/thungsao-rules, lib/hatyai-rules — the
// signage and the Stay Pass). Nothing here is new; every line is something a
// guest can already read on sannstay.com, on a wall, or on the pass.
//
// WHY NOT THE RULE MODULES THEMSELVES
//
// Sasani speaks to anyone on the internet, before they have booked. The house
// rules are written for a guest who is already checked in: Hat Yai's say where
// the lockbox is and where the parking key hangs ("behind the refrigerator…"),
// which by design only the Stay Pass shows (see app/checkin-form's parking
// section). So the facts are copied here, curated — the access details left
// out on purpose, and the brief tells her those come with the Stay Pass.
//
// When a rule or the FAQ changes, change it here too. The owner's own notes
// (Settings → Sasani) are read alongside this and win where they differ.
//
// Written in English: the model reads English best and answers in the guest's
// language anyway.

/** About the hotel as a whole. Hotel-specific facts (rules, parking, nearby) go in Settings → Sasani. */
export const BRAND_FACTS = [
  `How to book: on ${SITE_HOST} (Book now, or with Sasani in its chat)${HOTEL_LINE ? `, by LINE ${HOTEL_LINE}` : ''}, or on the OTA where the guest found us. Booking direct gets the best rate.`,
  'Before arrival every guest completes an online pre check-in: the link comes by email, or through the OTA for bookings made there. It asks for guest details and a photo of an ID for every guest.',
  'Self check-in: the personal door code is issued once the online check-in is done, from one day before arrival, and expires automatically at check-out time.',
  'Early check-in or late check-out: on request, in advance, subject to availability.',
  'Only the guests registered on the booking may stay overnight.',
  'No smoking indoors, e-cigarettes and vaping included.',
  `Guests are responsible for their own belongings; ${BRAND_NAME} is not responsible for items that go missing.`,
  HOTEL_CONTACT_LINE ? `Contact ${BRAND_NAME}: ${HOTEL_CONTACT_LINE}${HOTEL_INSTAGRAM ? `, Instagram ${HOTEL_INSTAGRAM}` : ''}.` : '',
].filter(Boolean).map(l => `- ${l}`).join('\n')

/** Per place, by slug. */
export const PLACE_FACTS: Record<string, string> = {}

/** What she must not give out, and where the guest gets it instead. */
export const WITHHELD =
  'Door codes, key-box / lockbox codes, where keys are kept, the exact parking location and its key, and Wi-Fi passwords are never given in this chat — not even a hint. They come with the Stay Pass after online check-in; say so.'
