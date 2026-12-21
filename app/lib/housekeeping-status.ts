// lib/housekeeping-status — the housekeeping room-status codes, in one place.
//
// Housekeeping does not describe a room with one word. It describes it with
// TWO axes at once, and the standard codes are the pair written together:
//
//        │ dirty │ cleaned, not inspected │ inspected  │
//   ─────┼───────┼────────────────────────┼────────────┤
//   V    │  VD   │          VC            │  VR / VCI  │
//   O    │  OD   │          OC            │     OC     │
//
//   OOO  Out of Order   — a real fault: burst pipe, dead air-con. Cannot be
//                         sold, and comes OUT of the occupancy denominator,
//                         because counting a broken room as unsold makes the
//                         hotel look like it failed to sell something it never
//                         had to sell.
//   OOS  Out of Service — minor: a dead bulb, a deep clean. Still counted as
//                         sellable, because it can be put back within the hour.
//
// The distinction between OOO and OOS is the only reason both exist: one moves
// the occupancy percentage and the other does not.
//
// Occupancy is never stored on this axis. It is derived from the bookings, so
// the code is computed, never saved — a room cannot drift into claiming it is
// vacant while someone is asleep in it.

/** What housekeeping records about a unit. Occupancy is NOT one of these. */
export type CleanStatus =
  | 'clean'          // inspected and ready to sell        → VR
  | 'inspection'     // cleaned, waiting on the supervisor → VC
  | 'cleaning'       // being made up right now            → still VD/OD
  | 'dirty'          // needs making up                    → VD/OD
  | 'out_of_order'   // OOO
  | 'out_of_service' // OOS
  | 'maintenance'    // legacy spelling of out_of_order

export type HkCode = 'VR' | 'VC' | 'VD' | 'OC' | 'OD' | 'OOO' | 'OOS'

export interface HkMeta {
  code: HkCode
  /** What the letters stand for. */
  name: string
  th: string
  /** One line a new housekeeper can act on. */
  hint: string
  bg: string
  fg: string
  /** Can the front desk put a new guest in it right now? */
  sellable: boolean
  /** Does it belong in the occupancy denominator? OOO does not. */
  counts: boolean
}

export const HK_META: Record<HkCode, HkMeta> = {
  VR:  { code: 'VR',  name: 'Vacant Ready',      th: 'ว่าง สะอาด ตรวจแล้ว พร้อมขาย',
         hint: 'Inspected — the desk can check a guest straight in.',
         bg: '#ECFDF5', fg: '#047857', sellable: true,  counts: true },
  VC:  { code: 'VC',  name: 'Vacant Clean',      th: 'ว่าง ทำความสะอาดแล้ว รอหัวหน้าตรวจ',
         hint: 'Cleaned, waiting on the supervisor to inspect.',
         bg: '#EFF6FF', fg: '#1D4ED8', sellable: true,  counts: true },
  VD:  { code: 'VD',  name: 'Vacant Dirty',      th: 'ว่าง ยังสกปรก ต้องทำความสะอาด',
         hint: 'Guest has gone; nobody has made it up yet.',
         bg: '#FEF2F2', fg: '#B91C1C', sellable: false, counts: true },
  OC:  { code: 'OC',  name: 'Occupied Clean',    th: 'มีแขกพัก และทำความสะอาดแล้ว',
         hint: 'Guest in place, room already serviced today.',
         bg: '#F0FDF4', fg: '#15803D', sellable: false, counts: true },
  OD:  { code: 'OD',  name: 'Occupied Dirty',    th: 'มีแขกพัก ต้องทำความสะอาดประจำวัน',
         hint: 'Stayover — needs a make-up while the guest is out.',
         bg: '#FFF7ED', fg: '#B45309', sellable: false, counts: true },
  OOO: { code: 'OOO', name: 'Out of Order',      th: 'ชำรุด ปิดซ่อม ขายไม่ได้',
         hint: 'Broken. Not sellable, and excluded from occupancy.',
         bg: '#F1F5F9', fg: '#334155', sellable: false, counts: false },
  OOS: { code: 'OOS', name: 'Out of Service',    th: 'ปิดใช้ชั่วคราว (ปัญหาเล็กน้อย)',
         hint: 'Minor issue or deep clean — sellable again quickly.',
         bg: '#FAF5FF', fg: '#7E22CE', sellable: false, counts: true },
}

/**
 * The code for a unit: what housekeeping recorded, crossed with whether a
 * guest is in it, crossed with whether anyone has been in to service it today.
 *
 * "cleaning" is not a code of its own — a half-made bed is still a dirty bed
 * to anyone deciding whether it can be sold. It keeps VD/OD and the UI shows
 * the progress separately, rather than inventing a letter nobody uses.
 *
 * WHY `servicedToday` HAS TO BE ASKED FOR
 *
 * `clean_status` carries no date. It changes when housekeeping presses a
 * button, and — by the trigger in migration 073 — when a booking is marked
 * checked_out. Nothing else moves it, which means an OCCUPIED unit keeps
 * whatever it said the last time anyone touched it, however many nights ago.
 *
 * Bed 110 at Thung Sao was last made up on 1 Nov 2026 and read `clean` on the
 * morning of 8 Nov, with a guest's bedding on it. The housekeeping round
 * showed it as "✓ สะอาดแล้ว" and the board showed OC, so the one person who
 * could have fixed it was told there was nothing to do. The flag was not
 * wrong about anything it was asked; it was asked the wrong question.
 *
 * So occupancy alone cannot produce OC. OC means "guest in place, room already
 * serviced TODAY" — a claim about today — and only today's cleaning log can
 * support it. A caller that does not know passes nothing and gets OD, which is
 * what an occupied room is every morning before the round reaches it: the
 * honest default, and the one that puts the unit on somebody's list rather
 * than quietly off it.
 */
export function hkCode(
  clean: CleanStatus | string | null | undefined,
  occupied: boolean,
  servicedToday = false,
): HkCode {
  switch (clean) {
    case 'out_of_order':
    case 'maintenance':     return 'OOO'
    case 'out_of_service':  return 'OOS'
    case 'dirty':
    case 'cleaning':        return occupied ? 'OD' : 'VD'
    case 'inspection':      return occupied ? (servicedToday ? 'OC' : 'OD') : 'VC'
    default:                return occupied ? (servicedToday ? 'OC' : 'OD') : 'VR'
  }
}

export const hkMeta = (
  clean: CleanStatus | string | null | undefined,
  occupied: boolean,
  servicedToday = false,
): HkMeta => HK_META[hkCode(clean, occupied, servicedToday)]

/** True while someone is actually working in the room. */
export const isBeingCleaned = (clean: CleanStatus | string | null | undefined) => clean === 'cleaning'

/** Every value the database will accept, newest spelling first. */
export const CLEAN_STATUSES: CleanStatus[] = [
  'dirty', 'cleaning', 'inspection', 'clean', 'out_of_order', 'out_of_service',
]

/**
 * The buttons housekeeping presses. Deliberately NOT the codes above: staff
 * record what they DID, and the code follows from that plus the booking.
 * Nobody should be able to press "VC" on a room with a guest in it.
 */
export const CLEAN_ACTION: Record<CleanStatus, { label: string; th: string; emoji: string }> = {
  dirty:          { label: 'Dirty',        th: 'สกปรก รอทำ',        emoji: '🔴' },
  cleaning:       { label: 'Cleaning',     th: 'กำลังทำ',           emoji: '🧹' },
  inspection:     { label: 'Clean',        th: 'ทำเสร็จ รอตรวจ',    emoji: '🔵' },
  clean:          { label: 'Inspected',    th: 'ตรวจแล้ว พร้อมขาย', emoji: '🟢' },
  out_of_order:   { label: 'Out of Order', th: 'ชำรุด ปิดซ่อม',      emoji: '🔧' },
  out_of_service: { label: 'Out of Svc',   th: 'ปิดชั่วคราว',        emoji: '🚫' },
  maintenance:    { label: 'Out of Order', th: 'ชำรุด ปิดซ่อม',      emoji: '🔧' },
}

/**
 * Is this unit out of the inventory altogether?
 *
 * NOT the same question as `sellable`, and the difference is the whole point.
 * A vacant dirty bed is not sellable *right now* — housekeeping has not been in
 * yet — but it is still stock: it gets sold for tonight and made up before the
 * guest arrives. Filtering availability on `sellable` would close the hostel
 * every morning, because every bed is dirty every morning.
 *
 * OOO and OOS are different in kind. A burst pipe or a dead air-con is not a
 * bed waiting to be made up, it is a bed that does not exist to sell, and
 * offering it to a guest at check-in is offering something we cannot hand over.
 */
export const isOutOfInventory = (clean: CleanStatus | string | null | undefined): boolean => {
  const code = hkCode(clean, false)
  return code === 'OOO' || code === 'OOS'
}
