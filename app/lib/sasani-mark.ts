// lib/sasani-mark — how a booking says Sasani handled it.
//
// Sasani books (the question chat on /stay, through /api/public/booking) and
// checks guests in or books walk-ins (the guided chat, through /api/stay/*).
// Both leave the word ซาซานิ in the booking's internal notes, inside the
// bracketed stamp the system already writes there ("[Self check-in · ซาซานิ ·
// 2026-11-14 15:40] PIN …"). Notes are what staff read on the booking, they
// need no migration, and they say WHAT she did and when, not only that she
// was involved.

/** The word every Sasani stamp carries. */
export const SASANI_MARK = 'ซาซานิ'

/** The stamp on a walk-in booked through the guided chat. */
export const SASANI_WALKIN_NOTE = '[ซาซานิ · แชท /stay] จองวอล์กอินผ่านแชท'

/** Did Sasani book or check in this booking? Read from its internal notes. */
export const handledBySasani = (notes: string | null | undefined): boolean =>
  !!notes && notes.includes(SASANI_MARK)
