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

/** About SANN as a whole — true of both places. */
export const SANN_FACTS = [
  'SANN runs two places to stay in Hat Yai, Songkhla: SANN Stay Hatyai, a whole house near Lee Garden Plaza for families and groups, and SANN Thungsao Hostel near the Hat Yai bus terminal, with men-only dorm beds and private rooms.',
  'How to book: on sannstay.com (Book now, or with Sasani in its chat), by LINE @245qdfzu, or on Airbnb or Booking.com. Booking direct (sannstay.com or LINE) gets the best rate.',
  'Before arrival every guest completes an online pre check-in: the link comes by email, or through Airbnb / Booking.com for bookings made there. It asks for guest details and a photo of an ID for every guest staying overnight — a passport (or a Malaysian Border Pass) for foreign guests; a Thai ID card is accepted for Thai nationals only. Thai law requires every overnight guest to be registered (TM.30 for foreign guests, the guest register for Thai guests).',
  'Self check-in at both places: the personal door code is issued once the online check-in is done, from one day before arrival, and expires automatically at check-out time. Arrive any time from check-in time.',
  'Early check-in or late check-out: on request, in advance, subject to availability.',
  'Only the guests registered on the booking may stay overnight; unregistered guests are charged the full nightly rate.',
  'No smoking anywhere indoors at either place, e-cigarettes and vaping included; smoking outside the property only. A smoke smell means a special cleaning fee.',
  'No pets at any SANN place.',
  'Quiet after 22:00 at both places; no parties or events.',
  'Guests are responsible for their own belongings; SANN is not responsible for items that go missing.',
  'Wi-Fi: high-speed, 100+ Mbps — fine for video calls and remote work.',
  'Cancellation for direct bookings: free until 7 days before arrival; within 7 days of arrival, or a no-show, the full price is charged. Bookings made on Airbnb or Booking.com follow the policy shown on that platform.',
  'SANN is on Instagram as @sannstayhatyai. Contact: LINE @245qdfzu, WhatsApp +66 65 634 6834, email sannascent.co@gmail.com — the team answers 24/7.',
].map(l => `- ${l}`).join('\n')

/** Per place, by slug. */
export const PLACE_FACTS: Record<string, string> = {
  hatyai: [
    'The whole house is the guests’ own for the stay — no other guests: 4 bedrooms over 3 floors, up to 8 guests.',
    'It is on a residential street with neighbours on both sides: keep the noise down after 22:00, including at the front of the house and the gate.',
    'In the house: a TV on the 1st floor; a steam iron at an ironing corner on the 3rd floor (an extension cord is there); no washing machine, but an Otteri coin laundry at the entrance of the lane.',
    'Nearby: Lee Garden Plaza about a 5-minute walk, Kim Yong Market about a 7-minute walk; Central Hat Yai, the Asean Night Bazaar, Hat Yai Municipal Park and Hat Yai train station are a short drive.',
    'Parking: one reserved space is included, in a lot about 200 m from the house (about a 2-minute drive). Extra cars THB 300 per car per night, added on the online check-in form with each car’s registration.',
    'Before check-out: turn off the air conditioning, lights and appliances, and tie up the rubbish bags and leave them out front.',
  ].map(l => `- ${l}`).join('\n'),
  thungsao: [
    'Dorm beds on the 2nd floor, men only, with a shared bathroom. The Double Room and the Family Room are on the 3rd floor, each with its own bathroom. Women and mixed groups are welcome in the private rooms.',
    'Every dorm bed has its own lockable locker.',
    'Dorm etiquette: quiet and lights out after 22:00 (use a phone light), headphones for all audio and calls, calls in the common area, no food in the dorm — use the kitchen / common area.',
    'The bed or room booked is the guest’s alone; please do not move to another. Only registered guests may enter the building.',
    'Parking: free, in front of the hostel — 2 car spaces and 10 motorbike spaces, first come first served. If the car spaces are taken, message the team and they help find a spot nearby.',
    'Photos are welcome in the common areas; no photos or videos inside the dorm.',
    'Before check-out: tie up your rubbish and leave it at the front of the house; turn off the air conditioning and lights when going out.',
  ].map(l => `- ${l}`).join('\n'),
}

/** What she must not give out, and where the guest gets it instead. */
export const WITHHELD =
  'Door codes, key-box / lockbox codes, where keys are kept, the exact parking location and its key, and Wi-Fi passwords are never given in this chat — not even a hint. They come with the Stay Pass after online check-in; say so.'
