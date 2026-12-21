// lib/stay-info — builds the check-in success info for a booking: unit,
// main-door PIN, key box (number + combo) and what to do on arrival.
//
// Three shapes, and they are not interchangeable: a Thungsao dorm bed (locker
// + keycard), a Thungsao private room (numbered box on 3F), and the Hat Yai
// house (lockbox at the front door, whole building to one party).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { roomLabel } from '@/lib/room-label'

export interface StayInfo {
  unitLabel: string
  floor: number | null
  doorPin: string | null
  doorPinExpiresAt: string | null
  keyBox: { number: string; code: string | null } | null
  items: string[]
  /** The lock refused to mint a code — staff are bringing it by hand. */
  pinPending?: boolean
  /**
   * A bed in a shared room, rather than a room of one's own.
   *
   * Read from the booking's bed_id here, at the only place that already knows
   * the difference, instead of being guessed later from the words in
   * unitLabel — that label is written in three languages and exists to be
   * read, not matched against.
   */
  isDorm?: boolean
  /**
   * The line of `items` that names the key box — and so the bed or room.
   *
   * The Thungsao check-in email leaves the unit out and sends the guest to
   * their stay pass for it, because a bed can be moved after the email has
   * gone (SANN00674 slept in the bed the email named, not the one they had
   * been moved to). This is the line it has to drop along with the label.
   */
  boxStep?: string
}

// 'zh' is accepted but not yet spoken here: every branch below renders it as
// English. Stage 2 gives these strings Chinese; until then the type says what
// callers may pass, and the branches say what comes out.
export type Lang = 'th' | 'en' | 'zh'

/** Shared by the single-booking and group paths so the wording cannot drift. */
export const drinkingWaterLine = (lang: Lang) =>
  lang === 'th' ? 'มีน้ำดื่ม ที่เครื่องกดน้ำ Coway บริเวณครัวส่วนกลาง ชั้น 1 ให้บริการ'
  : lang === 'zh' ? '1 楼公共厨房设有 Coway 饮水机，可免费取用饮用水'
  : 'Drinking water is available at the Coway dispenser in the shared kitchen, 1F'

export async function buildStayInfo(supabase: any, booking: any, lang: Lang = 'th'): Promise<StayInfo> {
  // A language this layer has no words for reads as English, never Thai — a
  // `lang === 'en'` test used to send every other value down the Thai branch,
  // which would have handed a Chinese guest the one language they are least
  // likely to read.
  const en = lang !== 'th'
  const pick = (th: string, e: string, zh: string) =>
    lang === 'th' ? th : lang === 'zh' ? zh : e
  const doorPin = booking.door_code ?? null
  const doorPinExpiresAt = booking.door_pin_expires_at ?? null
  const refill = drinkingWaterLine(lang)

  // Dorm bed?
  if (booking.bed_id) {
    const { data: bed } = await supabase
      .from('beds').select('bed_code, position, key_box_code, room_id').eq('id', booking.bed_id).maybeSingle()
    const { data: room } = bed
      ? await supabase.from('rooms').select('floor').eq('id', bed.room_id).maybeSingle()
      : { data: null }
    const code = bed?.bed_code ?? '-'
    const upper = bed?.position === 'upper'
    return {
      unitLabel: pick(
        `เตียง Dorm หมายเลข ${code} (${upper ? 'เตียงบน' : 'เตียงล่าง'})`,
        `Dorm bed no. ${code} (${upper ? 'upper bunk' : 'lower bunk'})`,
        `宿舍床位 ${code} 号（${upper ? '上铺' : '下铺'}）`),
      floor: room?.floor ?? 2,
      doorPin, doorPinExpiresAt,
      isDorm: true,
      keyBox: { number: code, code: bed?.key_box_code ?? null },
      // The key box holds two things, and the second one is a door: without
      // saying so, guests stand at the Dormitory holding a card they think is
      // only for the locker.
      // The locker's contents are listed one per line rather than run together
      // in a sentence: a guest standing in front of an open locker is checking
      // off what is in it, and a list can be counted where prose has to be
      // re-read. The towel earns its own line at the end too, because what to
      // do with it at check-out is the instruction housekeeping actually needs
      // followed — a towel left in the bunk is a towel nobody can count.
      boxStep: pick(`เปิดกล่องกุญแจหมายเลข ${code} เพื่อรับกุญแจล็อกเกอร์และคีย์การ์ดห้อง Dormitory (ชั้น 2)`,
             `Open key box no. ${code} to collect your locker key and Dormitory keycard (2F)`,
             `打开 ${code} 号钥匙盒，取出您的储物柜钥匙和宿舍门禁卡（2 楼）`),
      items: [
        pick(`เปิดกล่องกุญแจหมายเลข ${code} เพื่อรับกุญแจล็อกเกอร์และคีย์การ์ดห้อง Dormitory (ชั้น 2)`,
             `Open key box no. ${code} to collect your locker key and Dormitory keycard (2F)`,
             `打开 ${code} 号钥匙盒，取出您的储物柜钥匙和宿舍门禁卡（2 楼）`),
        pick('ใช้คีย์การ์ดแตะที่ประตูห้อง Dormitory เพื่อเข้าห้อง และกรุณาล็อกประตูทุกครั้งที่เข้าหรือออกจากห้อง',
             'Tap the keycard on the Dormitory door to enter, and please lock the door every time you go in or out',
             '用门禁卡刷宿舍门进入，进出时请务必锁好房门'),
        pick('ภายในล็อกเกอร์ (ในห้อง Dorm) มี: ไม้แขวนเสื้อ · ผ้าห่ม 1 ผืน · ผ้าเช็ดตัว 1 ผืน',
             'Your locker (inside the Dormitory) contains: coat hangers · 1 blanket · 1 bath towel',
             '储物柜（位于宿舍内）内有：衣架 · 被子 1 条 · 浴巾 1 条'),
        pick('🛏 เมื่อเช็คเอาต์ กรุณาแขวนผ้าเช็ดตัวไว้ที่เตียงนอนของท่าน',
             '🛏 When you check out, please hang your bath towel on your own bed',
             '🛏 退房时，请将浴巾挂在您的床位上'),
        refill,
        // Bold, and last, because it is the only line here that is a rule
        // rather than a direction. The others tell a guest how to get into
        // their bed; this one sets expectations for the night, and a guest who
        // skims past it reaches for the remote at noon.
        //
        // Phrased as when it IS on, not when it is off. 15:00 to 11:00 is
        // check-in to check-out, so a guest reads the hours they have it rather
        // than having to work out that the gap is the changeover.
        // See lib/rich-text for why the markers are safe in all four renderers.
        pick('❄️ **เครื่องปรับอากาศจะเปิดตั้งแต่เวลา 15:00–11:00 น. ของทุก ๆ วัน และปรับที่อุณหภูมิคงที่ 25 องศาเท่านั้น**',
             '❄️ **The air conditioning runs daily from 15:00 to 11:00, at a fixed 25°C**',
             '❄️ **空调每天 15:00–11:00 开放，温度固定为 25°C**'),
      ],
    }
  }

  // Whole house (Hat Yai) — one party, one building, no key box on a wall.
  //
  // The private-room branch below is written for Thungsao's 11/12: a numbered
  // key box on the third floor, bottled water in the room, the Coway machine in
  // the shared kitchen. Sent to a Hat Yai guest it reads as instructions for a
  // building they are not standing in, which is worse than no pass at all.
  //
  // Here the key is in the lockbox at the front of the house, and its code is a
  // property setting staff rotate (Admin → Settings) rather than anything on
  // the room.
  //
  // property_id is resolved through the room when the caller's select left it
  // out: this runs from six routes with six different column lists, and a
  // missing column would silently send a Hat Yai guest down the Thungsao
  // branch rather than fail where someone would notice.
  const propId = booking.property_id ?? (booking.room_id
    ? (await supabase.from('rooms').select('property_id').eq('id', booking.room_id).maybeSingle()).data?.property_id
    : null)
  if (propId) {
    const { data: prop } = await supabase
      .from('properties').select('property_type, lockbox_code').eq('id', propId).maybeSingle()
    if (prop?.property_type === 'house') {
      const code = prop?.lockbox_code ?? null
      return {
        unitLabel: roomLabel('WHOLE', en ? 'en' : 'th'),
        floor: null,
        doorPin, doorPinExpiresAt,
        keyBox: { number: pick('หน้าบ้าน', 'Front of the house', '屋前'), code },
        // No "wake the keypad with your palm" line here: every surface that
        // prints the door code — the pass, the self check-in screen, the guest
        // email — already prints that hint next to it, and a numbered step
        // repeating it read as two different doors.
        items: [
          pick(`เปิดกล่องกุญแจด้านขวามือหน้าบ้าน${code ? ` (รหัส ${code})` : ''} เพื่อรับคีย์การ์ดและกุญแจประตูรั้ว`,
               `Open the lockbox on the right at the front of the house${code ? ` (code ${code})` : ''} for the key card and the outer gate key`,
               `打开屋前右侧的钥匙盒${code ? `（密码 ${code}）` : ''}，取出门禁卡和外门钥匙`),
          pick('ประตูล็อกอัตโนมัติเมื่อปิด — ยกมือจับขึ้นอีกครั้งเพื่อความแน่ใจก่อนออกจากบ้าน',
               'The door locks itself when closed — lift the handle once more to be sure before you leave',
               '门关上后会自动上锁 — 离开前请再抬一次把手确认'),
          pick('เมื่อเช็คเอาต์ กรุณาคืนคีย์การ์ดและกุญแจรั้วเข้ากล่องกุญแจ และปิดแอร์กับไฟทุกดวง',
               'At check-out, please return the key card and gate key to the lockbox and turn off all air conditioners and lights',
               '退房时请将门禁卡和外门钥匙放回钥匙盒，并关闭所有空调和灯'),
        ],
      }
    }
  }

  // Private room (11 / 12)
  if (booking.room_id) {
    const { data: room } = await supabase
      .from('rooms').select('room_number, floor, key_box_code, key_box_number, capacity, bed_info').eq('id', booking.room_id).maybeSingle()
    // The box on the wall is labelled with a NUMBER; the room's name is prose.
    // Falls back to the name only when no number has been set yet.
    const num = room?.key_box_number ?? room?.room_number ?? '-'
    // One bottle per guest the room sleeps, rather than a hardcoded room number
    // that stopped matching when the rooms were renamed.
    const water = Math.max(2, Number(room?.capacity) || 2)
    const label = room?.key_box_number
      ? `${pick('ห้อง', 'Room', '房间')} ${room.key_box_number} · ${room.room_number}`
      : roomLabel(room?.room_number ?? '-', en ? 'en' : 'th')
    return {
      // Name + sleeping arrangement come from the room record (Admin → Rooms),
      // so renaming a room here no longer needs a code change.
      unitLabel: `${label}${room?.bed_info ? ` · ${room.bed_info}` : ''}`,
      floor: room?.floor ?? 3,
      doorPin, doorPinExpiresAt,
      keyBox: { number: num, code: room?.key_box_code ?? null },
      boxStep: pick(`เปิดกล่องกุญแจหมายเลข ${num} เพื่อรับกุญแจห้องของท่าน (ชั้น 3)`,
             `Open key box no. ${num} to collect your room key (3F)`,
             `打开 ${num} 号钥匙盒，取出您的房间钥匙（3 楼）`),
      items: [
        pick(`เปิดกล่องกุญแจหมายเลข ${num} เพื่อรับกุญแจห้องของท่าน (ชั้น 3)`,
             `Open key box no. ${num} to collect your room key (3F)`,
             `打开 ${num} 号钥匙盒，取出您的房间钥匙（3 楼）`),
        pick(`ภายในห้องมีน้ำดื่มบริการ ${water} ขวด`,
             `${water} complimentary bottles of water are provided in your room`,
             `房内提供免费瓶装水 ${water} 瓶`),
        refill,
      ],
    }
  }

  return { unitLabel: pick('ยังไม่ระบุห้อง', 'Room not assigned', '尚未安排房间'), floor: null, doorPin, doorPinExpiresAt, keyBox: null, items: [] }
}
