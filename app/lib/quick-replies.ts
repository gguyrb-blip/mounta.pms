// Quick replies for /admin/chat — the lines the desk types twenty times a day.
//
// Each fills the reply box (it never sends by itself, so it can be checked or
// added to first), in the guest's language, with this stay's own Wi-Fi, times
// and door code. A reply whose data is missing (no door code yet, a house with
// no Wi-Fi on file) is not offered rather than sent with a blank.

export type QLang = 'th' | 'en' | 'zh'

export interface QuickInfo {
  property: string
  checkIn: string
  checkOut: string
  checkOutDate: string
  wifiName: string | null
  wifiPassword: string | null
  doorCode: string | null
}

export interface QuickReply { id: string; label: string; text: (l: QLang, i: QuickInfo) => string; needs?: (i: QuickInfo) => boolean }

const day = (d: string, l: QLang) => new Date(`${d}T00:00:00`).toLocaleDateString(l === 'th' ? 'th-TH' : l === 'zh' ? 'zh-CN' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const pick = (l: QLang, th: string, en: string, zh: string) => (l === 'th' ? th : l === 'zh' ? zh : en)

export const QUICK_REPLIES: QuickReply[] = [
  { id: 'hello', label: '👋 ทักทาย', text: (l, i) => pick(l,
    `สวัสดีครับ ยินดีต้อนรับสู่ ${i.property} มีอะไรให้ช่วยแจ้งได้เลยครับ`,
    `Hello and welcome to ${i.property}! Let us know if there's anything we can help with.`,
    `您好，欢迎入住 ${i.property}！如有任何需要，请随时告诉我们。`) },
  { id: 'wifi', label: '📶 Wi-Fi', needs: i => !!i.wifiName, text: (l, i) => pick(l,
    `Wi-Fi: ${i.wifiName}${i.wifiPassword ? `\nรหัสผ่าน: ${i.wifiPassword}` : ''}`,
    `Wi-Fi: ${i.wifiName}${i.wifiPassword ? `\nPassword: ${i.wifiPassword}` : ''}`,
    `Wi-Fi：${i.wifiName}${i.wifiPassword ? `\n密码：${i.wifiPassword}` : ''}`) },
  { id: 'door', label: '🔑 รหัสประตู', needs: i => !!i.doorCode, text: (l, i) => pick(l,
    `รหัสประตูหลักคือ ${i.doorCode}# — แตะแป้นตัวเลขให้สว่างก่อน แล้วกดรหัสตามด้วย #`,
    `The main door code is ${i.doorCode}# — touch the keypad to light it up first, then enter the code followed by #.`,
    `大门密码是 ${i.doorCode}# —— 请先触摸键盘使其亮起，再输入密码并按 #。`) },
  { id: 'checkin', label: '🕒 เวลาเช็คอิน', text: (l, i) => pick(l,
    `เช็คอินได้ตั้งแต่ ${i.checkIn} น. ครับ รหัสประตูจะใช้ได้ตั้งแต่เวลานั้น`,
    `Check-in is from ${i.checkIn}. Your door code starts working from then.`,
    `入住时间为 ${i.checkIn} 起，门锁密码届时开始生效。`) },
  { id: 'checkout', label: '🕚 เช็คเอาต์', text: (l, i) => pick(l,
    `เช็คเอาต์ก่อน ${i.checkOut} น. วัน${day(i.checkOutDate, l)} ครับ กรุณาคืนกุญแจและคีย์การ์ดไว้ในกล่องกุญแจเดิม`,
    `Check-out is by ${i.checkOut} on ${day(i.checkOutDate, l)}. Please return your key and keycard to the same key box.`,
    `退房时间为 ${day(i.checkOutDate, l)} ${i.checkOut} 前，请将钥匙和门禁卡放回原钥匙盒。`) },
  { id: 'ok', label: '👍 รับทราบ', text: l => pick(l,
    'รับทราบครับ กำลังดำเนินการให้นะครับ',
    "Got it — we're on it.",
    '收到，我们正在处理。') },
  { id: 'hk', label: '🧹 แม่บ้านกำลังไป', text: l => pick(l,
    'แม่บ้านจะขึ้นไปภายใน 15 นาทีครับ',
    'Housekeeping will be with you within 15 minutes.',
    '保洁人员将在 15 分钟内到达。') },
  { id: 'wait', label: '⏳ รอสักครู่', text: l => pick(l,
    'ขอเวลาตรวจสอบสักครู่นะครับ เดี๋ยวแจ้งกลับครับ',
    'Give us a moment to check — we will get back to you shortly.',
    '请稍等，我们确认后马上回复您。') },
  { id: 'thanks', label: '🙏 ขอบคุณ', text: l => pick(l,
    'ขอบคุณที่มาพักกับเราครับ เดินทางปลอดภัย แล้วพบกันใหม่ครับ',
    'Thank you for staying with us — safe travels, and we hope to see you again!',
    '感谢您的入住，祝您旅途平安，期待再次相见！') },
]

/** The guest's language as one the quick replies are written in. */
export const toQLang = (lang: string | null | undefined): QLang => (lang === 'th' ? 'th' : lang?.startsWith('zh') ? 'zh' : 'en')
