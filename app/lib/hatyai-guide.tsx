// lib/hatyai-guide — the SANN Stay Hatyai house guide.
//
// Lives here rather than inside the check-in form because two pages hand it to
// the same guest: the screen they land on when they finish the form, and the
// stay pass the check-in email links to. They were not the same page, so a
// guest who arrived by email got the door code without the guide — the twelve
// things they actually need once they are inside the house.
//
// Static facility info (Wi-Fi, layout, where the bins go) that rarely changes;
// not worth a DB-driven CMS. The lockbox code is the one thing staff rotate
// often for security, so it is the only piece pulled live from
// properties.lockbox_code (Admin → Settings).
//
// THERE IS NO "how to use the keypad" SECTION, on purpose. It used to be the
// first thing here — palm, numbers light up, code then # — and every word of
// it is now played on the drawing of the actual lock, in the door-code card
// that sits above this guide on both pages that render it. Saying it twice
// made the second one the stale copy: when the wording changed, this is where
// the old sentence survived. Door LOCK Instructions below stays, because
// lifting the handle to lock and using the key card are things the animation
// does not show.
'use client'
import React from 'react'

/** The guide is written in the two languages the house is run in. A pass
 *  rendered in Chinese falls back to English, never to Thai. */
export type GuideLang = 'th' | 'en'

// Re-exported so the two pages that already import from here keep one import.
// They live in lib/hatyai-parking because the check-in POST route needs them
// too, and a route cannot pull in a 'use client' module.
import { PARKING_MAP, EXTRA_PARKING_THB } from './hatyai-parking'
import { BRAND_NAME } from '@/lib/brand'
export { PARKING_MAP, EXTRA_PARKING_THB }
// Drawn icons, not emoji — see components/line-icons for why.
import {
  AlertIcon, BulbIcon, CarIcon, ChecklistIcon, DoorIcon, GateIcon, HeartIcon, KeyIcon, PinIcon,
  ShirtIcon, TrashIcon, TvIcon, WasherIcon, WifiIcon,
} from '@/components/line-icons'

const LINK: React.CSSProperties = { color: 'var(--mt-terracotta)', fontWeight: 600 }
/** An icon inside a sentence takes the house colour; a "mind this" one, amber. */
const ICON_INLINE: React.CSSProperties = { color: 'var(--mt-terracotta)' }
const WARN: React.CSSProperties = { color: '#B45309' }

/**
 * Photographs of the reserved space, in the order a guest meets it: the key
 * they go looking for behind the fridge, the drive there, the gate they pull up
 * to, the bay with our banner on the wall behind it, and the lot's own
 * liability notice.
 *
 * A written address and a map pin get a guest to the right street. They do not
 * tell them which of the bays behind an identical metal gate is the one they
 * have paid for, which is the only question they are actually asking at 11pm
 * with a car running. Hence the photographs, and hence the SANN banner being
 * the thing that bay photo is centred on.
 *
 * The key is first because it is the first thing that goes wrong: "behind the
 * refrigerator, on a Naruto keychain" describes a dozen things in a kitchen
 * until you have seen it once.
 */
const PARKING_PHOTOS: { src: string; th: string; en: string }[] = [
  { src: '/parking-hatyai/key.jpg', th: 'กุญแจที่จอดรถ · อยู่หลังตู้เย็นในบ้าน', en: 'The parking key · behind the refrigerator in the house' },
  { src: '/parking-hatyai/route.jpg', th: 'เส้นทางจากบ้าน · ขับราว 2 นาที', en: 'The route from the house · about a 2-minute drive' },
  { src: '/parking-hatyai/gate.jpg', th: 'ประตูทางเข้าลานจอด', en: 'The entrance gate' },
  { src: '/parking-hatyai/bay.jpg', th: `ช่องจอดของเรา · มองหาป้าย ${BRAND_NAME}`, en: `Our bay · look for the ${BRAND_NAME} sign` },
  { src: '/parking-hatyai/notice.jpg', th: 'ป้ายแจ้งของลานจอด', en: 'The notice posted at the lot' },
]

/** A row that scrolls sideways: four portrait photos will not fit a phone, and
 *  stacking them buries everything written below the accordion. */
function ParkingPhotos({ lang }: { lang: GuideLang }) {
  return (
    <div style={{ display: 'flex', gap: 10, overflowX: 'auto', margin: '10px -2px 2px', padding: '0 2px 4px', WebkitOverflowScrolling: 'touch' }}>
      {PARKING_PHOTOS.map(p => (
        <a key={p.src} href={p.src} target="_blank" rel="noreferrer"
          style={{ flexShrink: 0, width: 132, textDecoration: 'none', color: 'inherit' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.src} alt={lang === 'th' ? p.th : p.en} loading="lazy"
            style={{ width: 132, height: 176, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--mt-line)', display: 'block', background: 'var(--mt-bg-2, #F2ECE5)' }} />
          <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)', lineHeight: 1.4, marginTop: 5 }}>
            {lang === 'th' ? p.th : p.en}
          </div>
        </a>
      ))}
    </div>
  )
}

export function hatyaiGuide(lockboxCode: string, lang: GuideLang): { icon: React.ReactNode; title: string; body: React.ReactNode }[] {
  const th = lang === 'th'
  return th ? [
  {
    icon: <DoorIcon />, title: 'การล็อกประตู', body: <>
      <p>ประตูจะล็อกอัตโนมัติเมื่อปิด</p>
      <p>เพื่อความแน่ใจ กรุณายกมือจับขึ้นหลังปิดประตู และลองผลักเบา ๆ อีกครั้งก่อนออกจากบ้าน</p>
      <p>หากใช้แป้นกดไม่สะดวก แนะนำให้ใช้คีย์การ์ดแทนครับ</p>
    </>,
  },
  {
    icon: <KeyIcon />, title: 'คีย์การ์ด', body: <>
      <p>คีย์การ์ดอยู่ในกล่องกุญแจ ด้านขวามือบริเวณหน้าบ้าน</p>
      <p><b>รหัสกล่องกุญแจ: {lockboxCode}</b></p>
    </>,
  },
  {
    icon: <GateIcon />, title: 'ประตูรั้วด้านนอก', body: <>
      <p>เพื่อความปลอดภัยเพิ่มเติม ท่านสามารถปิดและล็อกประตูรั้วเหล็กด้านนอกได้</p>
      <p>กุญแจเก็บไว้ในกล่องกุญแจเดียวกับคีย์การ์ด</p>
      <p>เมื่อใช้เสร็จ รบกวนเก็บกุญแจคืนในกล่องด้วยนะครับ <HeartIcon style={ICON_INLINE} /></p>
    </>,
  },
  {
    icon: <CarIcon />, title: 'ที่จอดรถ', body: <>
      <p>ที่พักมีที่จอดรถสำรองให้ <b>1 คัน</b></p>
      <p>กุญแจที่จอดรถอยู่ในบ้าน <b>หลังตู้เย็น</b> ติดอยู่กับพวงกุญแจการ์ตูนนารูโตะ</p>
      <p>หากต้องการที่จอดสำรองเพิ่ม <b>คันละ {EXTRA_PARKING_THB} บาทต่อคืน</b></p>
      <p style={{ marginTop: 8 }}><PinIcon style={ICON_INLINE} /> ที่จอดรถสำรอง (ห่างจากบ้านประมาณ 200 เมตร):<br /><a href={PARKING_MAP} target="_blank" rel="noreferrer" style={LINK}>เปิดใน Google Maps</a></p>
      <ParkingPhotos lang="th" />
      <p style={{ marginTop: 8 }}><b><AlertIcon style={WARN} /> จอดรถเสร็จแล้ว รบกวนปิดและล็อกประตูที่จอดรถทุกครั้ง</b></p>
    </>,
  },
  {
    icon: <BulbIcon />, title: 'สวิตช์ไฟหลัก', body: <>
      <p>สวิตช์ไฟหลักอยู่ที่:</p>
      <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
        <li>ข้างตู้เย็น ชั้น 1</li>
        <li>หลังประตูก่อนขึ้นชั้น 2</li>
      </ul>
    </>,
  },
  {
    icon: <WifiIcon />, title: 'ไวไฟ', body: <>
      <p>ชื่อไวไฟ: <b>sann stay</b></p>
      <p>รหัสผ่าน: <b>sannhatyai</b></p>
    </>,
  },
  {
    icon: <TvIcon />, title: 'โทรทัศน์', body: <>
      <p>ในบ้านมีทีวี <b>1 เครื่อง อยู่ที่ชั้น 1</b></p>
      <p>เคลื่อนย้ายได้หากจำเป็น แต่รบกวนใช้งานและเคลื่อนย้ายอย่างระมัดระวังนะครับ <HeartIcon style={ICON_INLINE} /></p>
    </>,
  },
  {
    icon: <ShirtIcon />, title: 'มุมรีดผ้า', body: <>
      <p>มีเตารีดไอน้ำให้บริการที่ชั้น 3</p>
      <p>เนื่องจากปลั๊กไฟอยู่ค่อนข้างไกล เราเตรียมปลั๊กพ่วงไว้ให้ที่มุมรีดผ้าแล้ว</p>
      <p style={{ marginTop: 8 }}><b><AlertIcon style={WARN} /> ก่อนใช้เตารีดไอน้ำ</b></p>
      <p>กรุณาตรวจสอบระดับน้ำในถังก่อนใช้ และเติมน้ำอย่างระมัดระวังหากจำเป็น</p>
      <p>เพื่อป้องกันน้ำรั่ว รบกวนปิดฝาให้แน่นหลังเติมน้ำ และระวังน้ำหกบริเวณมุมรีดผ้า</p>
      <p>ขอบคุณสำหรับความร่วมมือครับ <HeartIcon style={ICON_INLINE} /></p>
    </>,
  },
  {
    icon: <WasherIcon />, title: 'ซักผ้า', body: <>
      <p>ที่พักไม่มีเครื่องซักผ้า</p>
      <p>แต่มีร้านสะดวกซัก Otteri อยู่ปากซอย เดินทางสะดวกครับ</p>
    </>,
  },
  {
    icon: <TrashIcon />, title: 'ขยะ', body: <>
      <p>มีถังขยะในห้องนอนและห้องน้ำทุกห้อง</p>
      <p>ถังขยะหลักอยู่ข้างตู้เย็น ชั้น 1</p>
      <p>ถุงขยะสำรองอยู่ใต้อ่างล้างจานในครัว</p>
      <p>หากขยะเต็ม รบกวนมัดปากถุงให้เรียบร้อย แล้ววางไว้ใกล้เสาไฟฟ้าหน้าบ้าน</p>
      <p>รถเก็บขยะมาทุกคืนครับ</p>
    </>,
  },
  {
    icon: <ChecklistIcon />, title: 'ก่อนเช็คเอาต์', body: <>
      <p>รบกวนอย่าลืม:</p>
      <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
        <li>คืนคีย์การ์ดเข้ากล่องกุญแจ</li>
        <li>คืนกุญแจประตูรั้วเข้ากล่องกุญแจ</li>
        <li>ปิดแอร์ ไฟ และเครื่องใช้ไฟฟ้าทุกชิ้นก่อนออกจากบ้าน</li>
      </ul>
      <p>ช่วยให้เราเตรียมบ้านสำหรับผู้เข้าพักท่านต่อไป และเก็บของไว้ใช้ได้อย่างปลอดภัยครับ <HeartIcon style={ICON_INLINE} /></p>
    </>,
  },
  ] : [
  {
    icon: <DoorIcon />, title: 'Door Lock Instructions', body: <>
      <p>The door should lock automatically when closed.</p>
      <p>However, to ensure the door is securely locked, please lift the handle upward after closing the door and gently check the door once before leaving.</p>
      <p>If you find the keypad difficult to use, we recommend using the key card instead.</p>
    </>,
  },
  {
    icon: <KeyIcon />, title: 'Key Card Access', body: <>
      <p>A key card is available inside the lockbox located on the right-hand side at the front of the house.</p>
      <p><b>Lockbox code: {lockboxCode}</b></p>
    </>,
  },
  {
    icon: <GateIcon />, title: 'Outer Security Gate', body: <>
      <p>For extra security, you may also close and lock the outer metal gate.</p>
      <p>The key is stored together with the key card inside the lockbox.</p>
      <p>When you&apos;re finished, please place the key back in the lockbox for safekeeping <HeartIcon style={ICON_INLINE} /></p>
    </>,
  },
  {
    icon: <CarIcon />, title: 'Parking', body: <>
      <p>We provide <b>one reserved parking space</b>.</p>
      <p>The parking key is inside the house, <b>behind the refrigerator</b>, on a Naruto cartoon keychain.</p>
      <p>Additional reserved parking is <b>THB {EXTRA_PARKING_THB} per car per night</b>.</p>
      <p style={{ marginTop: 8 }}><PinIcon style={ICON_INLINE} /> Reserved parking (about 200 m from the house):<br /><a href={PARKING_MAP} target="_blank" rel="noreferrer" style={LINK}>Open in Google Maps</a></p>
      <ParkingPhotos lang="en" />
      <p style={{ marginTop: 8 }}><b><AlertIcon style={WARN} /> After parking, please close and lock the parking gate every time.</b></p>
    </>,
  },
  {
    icon: <BulbIcon />, title: 'Main Light Switch', body: <>
      <p>The main power switch is located:</p>
      <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
        <li>Next to the refrigerator on the 1st floor</li>
        <li>Behind the door before going up to the 2nd floor</li>
      </ul>
    </>,
  },
  {
    icon: <WifiIcon />, title: 'Wi-Fi', body: <>
      <p>Wi-Fi Name: <b>sann stay</b></p>
      <p>Password: <b>sannhatyai</b></p>
    </>,
  },
  {
    icon: <TvIcon />, title: 'Television', body: <>
      <p>We provide <b>1 TV in the house, on the 1st floor</b>.</p>
      <p>You may move it if needed, but please handle it carefully during use and movement <HeartIcon style={ICON_INLINE} /></p>
    </>,
  },
  {
    icon: <ShirtIcon />, title: 'Ironing Corner', body: <>
      <p>We provide a steam iron on the 3rd floor for your convenience.</p>
      <p>As the power outlet is located a bit far away, we have also prepared an extension cord for you at the ironing area.</p>
      <p style={{ marginTop: 8 }}><b><AlertIcon style={WARN} /> Before using the steam iron:</b></p>
      <p>Please check the water tank before use and refill it carefully if necessary.</p>
      <p>To prevent leaks, kindly ensure the cap is tightly closed after filling and avoid spilling water around the ironing area.</p>
      <p>Thank you for your cooperation <HeartIcon style={ICON_INLINE} /></p>
    </>,
  },
  {
    icon: <WasherIcon />, title: 'Laundry', body: <>
      <p>We do not have a washing machine at the property.</p>
      <p>However, there is an Otteri coin laundry conveniently located at the entrance of our lane.</p>
    </>,
  },
  {
    icon: <TrashIcon />, title: 'Trash & Garbage', body: <>
      <p>Trash bins are available in all bedrooms and bathrooms.</p>
      <p>The main trash bin is located next to the refrigerator on the 1st floor.</p>
      <p>Extra garbage bags can be found under the kitchen sink.</p>
      <p>If the trash becomes full, please tie the bag securely and place it near the electric pole in front of the house.</p>
      <p>Garbage collection takes place every night.</p>
    </>,
  },
  {
    icon: <ChecklistIcon />, title: 'Before Check-out', body: <>
      <p>Please remember to:</p>
      <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
        <li>Return the key card to the lockbox</li>
        <li>Return the outer gate key to the lockbox</li>
        <li>Turn off all air conditioners, lights, and electrical appliances before leaving</li>
      </ul>
      <p>This helps us prepare the property for the next guests and keeps everything safely stored for future use <HeartIcon style={ICON_INLINE} /></p>
    </>,
  },
  ]
}

/** The accordion, so both pages render the guide identically. */
export function HatyaiGuideSection({ lockboxCode, lang, title }: { lockboxCode: string; lang: GuideLang; title: string }) {
  return (
    <div style={{ marginTop: 16, textAlign: 'left' }}>
      {/* Hide the native <summary> disclosure triangle (inconsistent across
          browsers) in favour of the custom "+" chevron below. */}
      <style>{`.mt-guide summary::-webkit-details-marker { display: none; } .mt-guide summary::marker { content: ""; } .mt-guide-chev { transform: rotate(0deg); transition: transform .15s; } .mt-guide details[open] .mt-guide-chev { transform: rotate(45deg); }`}</style>
      <div style={{ fontSize: 11, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.18em', fontFamily: 'var(--ff-mono)', marginBottom: 8, textAlign: 'center' }}>
        {title}
      </div>
      <div className="mt-guide" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {hatyaiGuide(lockboxCode, lang).map((s, i) => (
          <details key={i} style={{ background: 'var(--mt-card, #fff)', borderRadius: 12, border: '1px solid var(--mt-line)', overflow: 'hidden' }}>
            <summary style={{ padding: '12px 14px', fontSize: 14, fontWeight: 500, cursor: 'pointer', listStyle: 'none', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ display: 'grid', placeItems: 'center', width: 30, height: 30, borderRadius: 9, background: '#FEF3F0', color: 'var(--mt-terracotta)', fontSize: 17, flexShrink: 0 }}>{s.icon}</span>
              <span style={{ flex: 1 }}>{s.title}</span>
              <span className="mt-guide-chev" style={{ display: 'inline-block', color: 'var(--mt-terracotta)', fontSize: 18, fontWeight: 700 }}>+</span>
            </summary>
            <div style={{ padding: '0 14px 14px', fontSize: 13, color: 'var(--mt-muted)', lineHeight: 1.6 }}>
              {s.body}
            </div>
          </details>
        ))}
      </div>
    </div>
  )
}
