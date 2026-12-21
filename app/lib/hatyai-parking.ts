// The Hat Yai parking facts, in one place.
//
// Three things need them and only one of the three can load React: the house
// guide (a client component), the check-in form (client), and the check-in POST
// route, which recomputes the charge server-side rather than trusting an amount
// that arrived from a page the guest can edit. So they live here, with no JSX
// and no 'use client', and hatyai-guide re-exports them for anything that was
// already importing from there.
//
// The house comes with ONE reserved space — its key hangs behind the fridge in
// the house, on a Naruto keychain. Only the cars beyond that one are charged.

/** The reserved space, about 200 m from the house. */
export const PARKING_MAP = 'https://maps.app.goo.gl/Zbs9mjUtmsNapLh1A?g_st=ic'

/** Baht per night, per car beyond the one that comes with the house. */
export const EXTRA_PARKING_THB = 300
