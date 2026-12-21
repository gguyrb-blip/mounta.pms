import { BRAND_NAME } from '@/lib/brand'
// lib/whatsapp-templates.ts — guest WhatsApp scripts, per property.
// These are NOT sent automatically (no WhatsApp Business API is connected) — the
// admin booking page shows a "📋 Copy" button per stage so staff pastes the text
// into their own WhatsApp app and sends it manually. Static host copy per the
// owner's own scripts; only the guest name / check-in link / review venue vary.

export type WhatsappMessage = { key: string; label: string; text: string }

// "Meg Smith" -> "Meg"; falls back to a friendly generic greeting.
//
// The title has to come off first. Names reach us as they are written on an ID
// or sent by a channel — "Mr. Surachat Chuaychob", "Miss Siriwan Thongtanod" —
// and taking the first word of those greets a guest as "Hi Mr.". A name that is
// ONLY a title leaves nothing, which the caller already handles by falling back
// to a generic hello.
const NAME_TITLES = /^(MR|MRS|MS|MISS|MASTER|MSTR|DR|KHUN|PROF)\.?$/i
export function firstNameOf(fullName?: string | null): string | null {
  const words = (fullName || '').trim().split(/\s+/).filter(Boolean)
  const first = words.find(w => !NAME_TITLES.test(w))
  return first || null
}

// A wa.me deep link that opens a chat with the given number, pre-filled with text.
// Deliberately does NOT guess a country code for a bare local number (e.g. adding
// 66 to a "0…" Thai-looking number) — a wrong guess would send a private guest
// message to a stranger's real phone number. We only strip formatting characters
// from what the guest/staff entered (the check-in form already asks for the
// number "with country code"); too-short input returns null so the caller can
// hide the button instead of producing a broken/misleading link.
export function waLink(phone: string | null | undefined, text: string): string | null {
  const digits = (phone || '').replace(/\D/g, '')
  if (digits.length < 8) return null
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

const MAPS_URL = 'https://maps.app.goo.gl/ghv3YTWrhujW2XqN9?g_st=ic'
const THUNGSAO_MAPS_URL = 'https://maps.app.goo.gl/kWWXxpaFkNqEHKHM7'

/**
 * The message that goes out the moment the check-in form is submitted.
 *
 * In the guest's OWN language, which is the one thing this stage knows for
 * certain: `bookings.lang` is written by the form they have just finished, so
 * by the time this is sent it is not a guess. Every other script here is
 * English because at those stages there is nothing to go on.
 *
 * It promises four things and all four are really on the Hat Yai pass — the
 * door code card, the parking section of hatyaiRules(), Wi-Fi, and the chat.
 * Nothing is repeated here on purpose: a code pasted into WhatsApp is a code
 * that goes stale the moment it rotates, while the pass always shows the
 * current one.
 */
const AFTER_FORM: Record<'th' | 'en' | 'zh', (link: string) => string> = {
  th: link => `ท่านได้ทำการเช็คอินออนไลน์เรียบร้อยแล้ว ✅

นี่คือ Stay Pass ของท่าน — รหัสเข้าที่พัก ข้อมูลที่จอดรถ Wi-Fi และรายละเอียดการเข้าพักทั้งหมดอยู่ในนี้ และจะแสดงรหัสล่าสุดให้เสมอ

${link}

แนะนำให้บันทึกลิงก์นี้ไว้ เปิดดูได้ตลอดการเข้าพัก

หากมีอะไรให้เราช่วยเหลือ ติดต่อเราได้ตลอดเวลาทาง WhatsApp นี้ หรือกดแชทในหน้า Stay Pass

ยินดีต้อนรับสู่ ${BRAND_NAME} 🤍`,

  en: link => `You're all checked in online ✅

Here is your Stay Pass — your door code, parking details, Wi-Fi and everything else about your stay are in here, and it always shows the current codes:

${link}

Worth saving the link — you can open it any time during your stay.

If there is anything we can help with, message us here on WhatsApp or tap Chat inside your Stay Pass, any time.

Welcome to ${BRAND_NAME} 🤍`,

  zh: link => `您已完成在线入住登记 ✅

这是您的 Stay Pass —— 门锁密码、停车信息、Wi-Fi 以及入住的所有细节都在里面，并会随时显示最新密码：

${link}

建议把链接保存下来，入住期间随时都可以打开。

如需任何帮助，欢迎随时通过 WhatsApp 联系我们，或在 Stay Pass 页面点击聊天。

欢迎来到 ${BRAND_NAME} 🤍`,
}

const LANG_LABEL: Record<'th' | 'en' | 'zh', string> = { th: 'ไทย', en: 'English', zh: '中文' }

export function buildHatyaiWhatsappMessages(input: {
  guestName?: string | null
  checkinLink?: string | null
  bookingSource?: string | null
  stayPassUrl?: string | null
  /** What the guest chose on the check-in form — `bookings.lang`. */
  lang?: string | null
}): WhatsappMessage[] {
  const name = firstNameOf(input.guestName)
  const greet = name ? `Hi ${name},` : 'Hi there,'
  const lang: 'th' | 'en' | 'zh' =
    input.lang === 'th' || input.lang === 'zh' ? input.lang : 'en'

  const messages: WhatsappMessage[] = [
    {
      key: 'after_booking',
      label: 'After booking',
      text: `${greet} thanks for booking with us.

I'll send your check-in details before your arrival.

In the meantime, if you have any questions or need any recommendations, feel free to reach out. Looking forward to hosting you!`,
    },
    {
      key: 'before_arrival',
      label: 'Before arrival · check-in form link',
      text: `Hello from ${BRAND_NAME} 🤍

We're looking forward to welcoming you soon 😊

Before your arrival, we kindly ask you to complete the online check-in process for guest registration and Thai immigration requirements (TM.30). via this link:

${input.checkinLink || '(generate the check-in form link first)'}

Check in time: 15:00 pm
📋 Please provide:
• Estimated arrival time

🔐 Your door access code and full check-in details will be sent after check-in completed.

📍 Property Location
${BRAND_NAME}
100m from Lee Garden
${MAPS_URL}

If you have any questions before arrival, please feel free to contact us anytime ✨

See you soon at ${BRAND_NAME} 🤍`,
    },
    {
      // Chronologically between the form link and the during-stay check-up:
      // the guest has just pressed submit and is waiting to be told it worked.
      key: 'after_checkin_form',
      label: `After check-in form · Stay Pass (${LANG_LABEL[lang]})`,
      text: AFTER_FORM[lang](
        input.stayPassUrl || '(open the booking and copy the Stay Pass link first)'),
    },
    {
      key: 'during_stay',
      label: 'After check-in · during stay',
      text: `${greet}

Just checking in to make sure everything is okay after your arrival.

We hope you were able to enter the house smoothly and that everything is comfortable for you so far.

⚠️ Important House Reminder

Please kindly make sure to turn off all air conditioners, lights, and electrical appliances every time before leaving the house, or whenever they are not in use.

This helps us save energy, prevent unnecessary electricity usage, and keep the house safe.

If you need any help, have any questions, or if there is anything we can assist with during your stay, please feel free to contact us anytime.

Enjoy your stay at ${BRAND_NAME} 🤍`,
    },
    {
      key: 'before_checkout',
      label: 'Before check-out',
      text: `Hi, hope you had a great stay!

Checkout time is 12:00 Noon Today

I've attached your checkout instructions.
• Turn things off - Turn off all lights, air conditioners, TVs, and electrical appliances before leaving.
• Lock up - Return the key card and gate key to the lockbox and make sure all doors are securely locked.
• After you already checked-out, please let me know 😊

Let me know if there's anything I can do for you before you go.`,
    },
  ]

  // After check-out (review request) — wording depends on the booking channel.
  const src = (input.bookingSource || '').toLowerCase()
  if (src === 'airbnb') {
    messages.push({
      key: 'after_checkout',
      label: 'After check-out · review request (Airbnb)',
      text: `Hi,

Thank you again for staying with us — we hope you had a great time here and enjoyed your stay!

If you have a moment, we'd really appreciate it if you could leave us a quick review. Your feedback means a lot to our small team, and we'll be sure to leave one for you as well.

Reviews help us stay visible to future guests and keep our small business going. If you had a great stay, a 5-star review truly means the world to us. Just so you know — on Airbnb, even a 4-star review can seriously affect our ability to attract future guests, as the system sees it as a sign that we didn't fully meet expectations.

If there's anything we could've done better, we'd be very grateful if you could let us know directly instead. We're always looking to improve and would appreciate the chance to make things right.

Even a short review would mean so much. Wishing you safe and inspiring travels — we'd love to welcome you back someday!

${BRAND_NAME}!`,
    })
  } else if (src === 'booking_com' || src === 'trip_com') {
    messages.push({
      key: 'after_checkout',
      label: 'After check-out · review request (Booking.com / Trip.com)',
      text: `Hi!
Thank you again for staying with us — we hope you had a great time here and enjoyed your stay at ${BRAND_NAME}!

If you have a moment, we would really appreciate it if you could leave us a quick review on Booking.com. Your feedback means a lot to our small team and really helps future guests feel confident when choosing our place.

Reviews help us stay visible to future guests and support our small business as we continue to grow.

If you had a great stay, a 10/10 review on Booking.com/Trip.com would truly mean the world to us.

If there's anything we could've done better, we would be very grateful if you could let us know directly. We are always looking to improve and would appreciate the chance to make things better.

Even a short review would mean so much to us.

Wishing you safe and happy travels — we would love to welcome you back someday!

${BRAND_NAME} 🤍`,
    })
  }

  return messages
}

// ── SANN Thungsao Hostel ────────────────────────────────────────────────
//
// A different building and a different kind of stay, so a different script:
// Hat Yai is a whole house let to one party, Thung Sao is a dorm where each
// guest has one numbered bed and a key box of their own. What has to be said
// changes with that — the air-conditioning reminder belongs to a house someone
// leaves empty, and the bed reminder belongs to a room shared with strangers.
export function buildThungsaoWhatsappMessages(input: {
  guestName?: string | null
  bedLabel?: string | null
  keyBoxNumber?: string | null
  stayPassUrl?: string | null
  checkOutDate?: string | null
  checkOutTime?: string | null
}): WhatsappMessage[] {
  const name = firstNameOf(input.guestName)
  const greet = name ? `Hi ${name},` : 'Hi there,'
  const bed = input.bedLabel?.trim() || null
  const box = input.keyBoxNumber?.trim() || null
  const coTime = (input.checkOutTime || '11:00').slice(0, 5)
  // "Sun, 13 Sept" rather than "2026-09-13". The ISO form is what the database
  // holds; a guest reading it on a phone has to decode it.
  const coDate = input.checkOutDate && !Number.isNaN(Date.parse(input.checkOutDate))
    ? new Date(input.checkOutDate + 'T00:00:00').toLocaleDateString('en-GB',
        { weekday: 'short', day: 'numeric', month: 'short' })
    : null

  // Written out rather than left as a placeholder: a script pasted with
  // "{{bed}}" still in it is a message that goes to a guest looking broken, and
  // the person pasting is usually in a hurry.
  const bedLine = bed
    ? `Your bed is *${bed}*${box ? ` and your key box is *#${box}*` : ''}.`
    : 'Your bed number and key box are on your Stay Pass.'

  const sleepWhere = bed
    ? `⚠️ Please sleep only in bed *${bed}*. Every other bed belongs to another guest who has paid for it, so using one that is not yours may be charged for.`
    : '⚠️ Please sleep only in the bed assigned to you. Every other bed belongs to another guest who has paid for it, so using one that is not yours may be charged for.'

  return [
    {
      key: 'after_checkin',
      label: 'After check-in · welcome',
      text: `Welcome to ${BRAND_NAME} 🏡

${greet}

${bedLine}

${sleepWhere}

Everything else — door code, key box code, Wi-Fi and house rules — is on your Stay Pass, and it always shows the current codes:
${input.stayPassUrl || '(open the booking and copy the Stay Pass link first)'}

Check-out is${coDate ? ` ${coDate}` : ''} by ${coTime}.

Message us here any time — we reply at any hour.`,
    },
    {
      key: 'before_checkout',
      label: 'Before check-out · reminder',
      text: `${greet} hope you have had a good stay 🤍

A quick reminder that check-out is${coDate ? ` ${coDate}` : ' tomorrow'} by ${coTime}.

Before you go, please:
• Leave your towel, pillow and blanket on your bed
• Put the key and keycard back into ${box ? `key box *#${box}*` : 'your key box'} and scramble the dial
• Take everything of your own from your bed and locker
• Let us know here once you are out 😊

Need a later check-out, or somewhere to leave your bags for the day? Just reply here and we will sort it out.`,
    },
    {
      key: 'after_checkout',
      label: 'After check-out · Google review',
      text: `Thank you for staying with us 🙏

${greet} we hope Hat Yai treated you well and that you slept comfortably.

If the stay was a good one, a short review on Google genuinely helps a small hostel like ours — it is how most of our guests find us:
${THUNGSAO_MAPS_URL}

And if anything fell short, please tell us here first instead. We would much rather fix it than read about it later.

Safe travels — we would love to have you back 🤍

${BRAND_NAME}`,
    },
  ]
}
