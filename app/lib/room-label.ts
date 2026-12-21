// How a room is named on screen.
//
// Staff type the room's name in Admin → Rooms and it can be anything: a bare
// number ("111"), or a full OTA-style name ("10-Bed Male Dormitory Room",
// "Family Room with Private Bathroom"). Prefixing "Room"/"ห้อง" unconditionally
// produced "Room 10-Bed Male Dormitory Room", so the word is only added when
// the name is a bare number and would otherwise read as a loose digit.
export function roomLabel(roomNumber: string | null | undefined, lang: 'th' | 'en' = 'en'): string {
  const n = (roomNumber ?? '').trim()
  if (!n) return lang === 'th' ? 'ห้อง' : 'Room'
  if (n === 'WHOLE') return lang === 'th' ? '🏠 ทั้งหลัง' : '🏠 Whole House'
  if (/^\d+[A-Za-z]?$/.test(n)) return lang === 'th' ? `ห้อง ${n}` : `Room ${n}`
  return n
}
