// lib/thungsao-rules — the house rules on the wall at SANN Thungsao Hostel,
// in the two languages the signage is printed in.
//
// Kept as data rather than markup so the stay page, and anything later that
// needs them (an email, a printed sheet), all read the same source. Wording
// follows the printed signage exactly — a guest who reads this on their phone
// and then sees the poster must not find two different sets of rules.

export type RuleLang = 'th' | 'en' | 'zh'

/** One line of signage. zh is optional so a new rule can be added in the two
 *  printed languages first and translated after — pick() falls back to en. */
export interface RuleText { th: string; en: string; zh?: string }

/** The one place that decides what a guest actually reads. Chinese falls back
 *  to English, never to Thai: an untranslated line is still readable that way. */
export const ruleText = (x: RuleText, lang: RuleLang): string =>
  lang === 'th' ? x.th : lang === 'zh' ? (x.zh ?? x.en) : x.en

export interface RuleSection {
  icon: string
  title: RuleText
  /** Bullet points. */
  items: RuleText[]
  /** The small caveat printed under some sections. */
  note?: RuleText
}

export const RULES_TITLE = { th: 'กฎการเข้าพัก', en: 'Our Rules', zh: '入住须知' }
export const RULES_WELCOME = {
  th: 'ยินดีต้อนรับสู่ ซานน์ ทุ่งเสา โฮสเทล — พวกเราดีใจมากที่ได้ต้อนรับคุณเข้าพักที่ SANN Thungsao Hostel เพื่อให้ทุกคนได้พักอย่างสบายและรู้สึกเหมือนอยู่บ้าน รบกวนอ่านข้อแนะนำเล็ก ๆ น้อย ๆ ด้านล่างนี้ก่อนเข้าพักนะครับ',
  en: 'Welcome to SANN Thungsao Hostel — we’re so glad to have you with us. Sharing a space works best when everyone knows the guidelines, so please take a moment to read them below.',
  zh: '欢迎入住 SANN Thungsao Hostel——很高兴与您相聚。共享空间需要大家彼此体谅，请花一点时间阅读以下须知。',
}
export const RULES_FOOTER = { th: 'ที่ที่ทุกการเข้าพักรู้สึกเหมือนบ้าน', en: 'Where every stay feels like home', zh: '让每一次入住都像回家' }

export const THUNGSAO_RULES: RuleSection[] = [
  {
    icon: '🕒',
    title: { th: 'เช็คอิน — เช็คเอาท์', en: 'Check-in & check-out', zh: '入住与退房' },
    items: [
      { th: 'เช็คอิน 15:00 เป็นต้นไป', en: 'Check-in from 15:00', zh: '入住时间：15:00 起' },
      { th: 'เช็คเอาท์ ก่อน 11:00 น.', en: 'Check-out before 11:00', zh: '退房时间：11:00 前' },
    ],
    note: {
      th: 'หากต้องการเช็คอินก่อนเวลา หรือเช็คเอาท์เลท สามารถแจ้งเราไว้ล่วงหน้าได้เลยนะครับ เราจะพยายามช่วยดูให้เท่าที่สามารถทำได้',
      en: 'Need early check-in or late check-out? Just let us know in advance — we’ll do our best to accommodate.',
      zh: '需要提前入住或延迟退房？请提前告知我们，我们会尽力为您安排。',
    },
  },
  {
    icon: '🔐',
    title: { th: 'การเข้าอาคาร', en: 'Getting in', zh: '进入方式' },
    items: [
      // One day before, not on the day: the door PIN is issued the day before
      // arrival, so that is genuinely the earliest a check-in can hand one out
      // — and the printed guide and the OTA messages both say so. This line
      // used to say "on arrival day", which sent guests who had already checked
      // in looking for a code that was sitting on their pass.
      { th: 'ทำเช็คอินออนไลน์ได้ตั้งแต่ 1 วันก่อนวันเข้าพัก เพื่อรับรหัสประตู', en: 'Complete online check-in from one day before arrival to receive your door code', zh: '最早可于入住前一天完成线上登记，即可获得大门密码' },
      { th: 'รหัสจะหมดอายุอัตโนมัติเมื่อถึงเวลาเช็คเอาท์', en: 'The code expires automatically at your check-out time', zh: '密码将在您的退房时间自动失效' },
      { th: 'เก็บรหัสเป็นความลับ — ห้ามแชร์ให้คนนอก', en: 'Keep your code private — do not share it', zh: '请妥善保管密码，切勿转告他人' },
      { th: 'ล็อกประตูหลักทุกครั้งที่ออกจากอาคาร', en: 'Lock the main door every time you leave', zh: '每次外出请务必锁好大门' },
      { th: 'เฉพาะผู้เข้าพักที่ลงทะเบียนเท่านั้นที่เข้าอาคารได้', en: 'Only registered guests may enter the building', zh: '仅限已登记的住客进入楼内' },
    ],
  },
  {
    icon: '🛏️',
    title: { th: 'พื้นที่ของเรา', en: 'Our space', zh: '我们的空间' },
    items: [
      { th: 'เตียงห้องรวมชาย (ชั้น 2) · ห้องน้ำรวม', en: 'Dorm bed (2F) · male only · shared bathroom', zh: '宿舍床位（2 楼）· 仅限男性 · 共用卫浴' },
      { th: 'ห้องเตียงเดี่ยว และห้องครอบครัว (ชั้น 3) มีห้องน้ำในตัว', en: 'Double Room (3F) and Family Room (3F) · private bathroom', zh: '双人房（3 楼）与家庭房（3 楼）· 独立卫浴' },
      { th: 'เตียงหรือห้องที่จองไว้เป็นของท่านเท่านั้น กรุณาอย่าย้ายที่นอน', en: 'The bed or room you booked is yours alone — please don’t move to another', zh: '请使用您预订的床位或房间，勿自行更换' },
      { th: 'ไม่อนุญาตให้มีผู้เข้าพักค้างคืนเพิ่มเติมนอกเหนือจากการจอง', en: 'No extra guests may sleep in your bed or room', zh: '不得让未登记人员在您的床位或房间留宿' },
      { th: 'ผู้เข้าพักที่ไม่ได้ลงทะเบียนจะถูกคิดค่าบริการเต็มราคาต่อคืน', en: 'Unregistered guests will be charged at the full nightly rate', zh: '未登记入住者将按全额房价收费' },
    ],
    note: {
      th: 'ห้องรวมของเราเป็นห้องชายเท่านั้น ผู้เข้าพักหญิงและกลุ่มผสม ยินดีต้อนรับที่ห้องเตียงเดี่ยวหรือห้องครอบครัวนะครับ',
      en: 'Our dormitory is male-only. Female and mixed groups are welcome in the Double or Family Room.',
      zh: '宿舍仅限男性入住；女性及混合团体欢迎选择双人房或家庭房。',
    },
  },
  {
    icon: '🚭',
    title: { th: 'ห้ามสูบบุหรี่', en: 'No smoking', zh: '禁止吸烟' },
    items: [
      { th: 'ห้ามสูบบุหรี่ทุกชนิดภายในอาคาร รวมถึงบุหรี่ไฟฟ้า', en: 'Strictly no smoking anywhere inside the building — including e-cigarettes', zh: '楼内任何区域严禁吸烟，电子烟同样禁止' },
      { th: 'อนุญาตให้สูบนอกอาคารเท่านั้น', en: 'Smoking is permitted outside the property only', zh: '仅可在建筑外吸烟' },
    ],
    note: {
      th: 'หากมีกลิ่นบุหรี่จะมีค่าทำความสะอาดพิเศษ และส่งผลกระทบต่อผู้เข้าพักท่านอื่น',
      en: 'Smoke odour will incur a special cleaning fee and affects everyone sharing the space.',
      zh: '烟味将收取特殊清洁费，并会影响共享空间的其他住客。',
    },
  },
  {
    icon: '🐾',
    title: { th: 'ไม่รับสัตว์เลี้ยง', en: 'No pets', zh: '禁止携带宠物' },
    items: [
      { th: 'ขออภัยนะครับ ที่พักไม่อนุญาตให้นำสัตว์เลี้ยงเข้าพัก', en: 'We’re sorry, pets are not allowed on the property', zh: '很抱歉，本住宿不接受宠物' },
      { th: 'เพื่อรักษาความสะอาดและความสบายสำหรับแขกท่านถัดไป', en: 'This is to ensure cleanliness for all future guests', zh: '这是为了保持环境清洁，让每位住客安心' },
    ],
  },
  {
    icon: '🎉',
    title: { th: 'เสียงรบกวนและงานเลี้ยง', en: 'Noise & parties', zh: '噪音与聚会' },
    items: [
      { th: 'หลังเวลา 22:00 น. รบกวนลดเสียงทั่วทั้งอาคารของโฮสเทล', en: 'Quiet hours after 22:00 throughout the property', zh: '22:00 后全区域请保持安静' },
      { th: 'ไม่อนุญาตให้จัดปาร์ตี้ หรืองานอีเวนต์ภายในโฮสเทล แต่การนั่งทานอาหาร พูดคุย สามารถทำได้ที่บริเวณพื้นที่ส่วนรวม', en: 'No parties or events anywhere in the hostel', zh: '旅舍内任何区域禁止举办聚会或活动' },
      { th: 'รบกวนเบาเสียงบริเวณทางเดินและบันไดในเวลากลางคืน', en: 'Please keep your voice low in corridors and on stairs at night', zh: '夜间在走廊与楼梯请轻声交谈' },
      { th: 'ปิดแอร์ พัดลม และไฟเมื่อใช้งานเป็นคนสุดท้าย', en: 'Turn off AC, fans and lights when you’re the last to leave a room', zh: '最后离开房间时，请关闭空调、风扇与灯光' },
    ],
  },
  {
    icon: '🏠',
    title: { th: 'มารยาทในห้องรวม', en: 'Dorm etiquette', zh: '宿舍礼仪' },
    items: [
      { th: 'หลัง 22:00 น. รบกวนคุยโทรศัพท์ที่พื้นที่ส่วนกลาง', en: 'Quiet after 22:00 — use the common area for calls', zh: '22:00 后请保持安静，通话请到公共区域' },
      { th: 'ใช้หูฟังทุกครั้งเมื่อฟังเสียงหรือคุยสาย', en: 'Use headphones for all audio and calls', zh: '收听音频或通话请使用耳机' },
      { th: 'ปิดไฟหลัง 22:00 น. — ใช้ไฟจากโทรศัพท์แทน', en: 'Lights out after 22:00 — use your phone light', zh: '22:00 后请熄灯，可使用手机照明' },
      { th: 'ไม่ทานอาหารในห้องรวม — ใช้ครัวหรือพื้นที่ส่วนกลาง', en: 'No food in the dorm — use the kitchen/common area', zh: '宿舍内请勿饮食，请到厨房或公共区域' },
      { th: 'ก่อนออกจากบ้าน รบกวนปิดแอร์และปิดไฟทุกครั้ง', en: 'Please turn off the AC and lights whenever you go out', zh: '外出时请关闭空调与灯光' },
      { th: 'ก่อนเช็คเอาท์ รบกวนมัดถุงขยะให้เรียบร้อย และนำมาวางไว้บริเวณหน้าบ้านนะครับ', en: 'Before check-out, please tie up your rubbish and leave it at the front of the house', zh: '退房前请将垃圾打包，放置于屋前' },
    ],
  },
  {
    icon: '🔒',
    title: { th: 'ของมีค่า', en: 'Valuables', zh: '贵重物品' },
    items: [
      { th: 'โปรดรับผิดชอบต่อทรัพย์สินของท่าน หากสูญหายทางที่พักจะไม่รับผิดชอบ',
        en: 'Please take responsibility for your own belongings. The property is not responsible for items that go missing.',
        zh: '请自行负责保管您的财物。物品如有遗失，本住宿不承担责任。' },
      { th: 'สำหรับห้อง Male Dormitory มีล็อกเกอร์ส่วนตัวพร้อมกุญแจให้บริการ',
        en: 'The Male Dormitory has a personal lockable locker for each bed',
        zh: '男生宿舍每个床位均配有带锁的个人储物柜' },
    ],
  },
  {
    icon: '🅿️',
    title: { th: 'ที่จอดรถ', en: 'Parking', zh: '停车' },
    items: [
      { th: 'จอดรถฟรีหน้าโฮสเทล', en: 'Free parking in front of the hostel', zh: '旅舍门前免费停车' },
      { th: 'รถยนต์ประมาณ 2 คัน', en: '2 car spaces', zh: '汽车车位 2 个' },
      { th: 'มอเตอร์ไซค์ประมาณ 8–10 คัน', en: '10 motorbike spaces', zh: '摩托车车位 10 个' },
      { th: 'ที่จอดรถส่วนรวม ไม่สามารถทำการจองได้', en: 'First come, first served', zh: '先到先停' },
    ],
    note: {
      th: 'หากที่จอดรถยนต์เต็ม ทักหาเราได้เลยนะครับ เราจะช่วยหาที่จอดใกล้ ๆ ให้',
      en: 'If the car spaces are taken, message us — we’ll help you find a spot nearby.',
      zh: '若汽车车位已满，请联系我们，我们会协助您在附近寻找车位。',
    },
  },
  {
    icon: '📷',
    title: { th: 'การถ่ายภาพ', en: 'Photography', zh: '拍照' },
    items: [
      { th: 'ถ่ายรูปในพื้นที่ส่วนกลางได้ตามสบาย', en: 'Photos are welcome in common areas', zh: '公共区域欢迎拍照' },
      { th: 'ห้ามถ่ายรูปหรือวิดีโอในห้องรวม', en: 'No photos or videos inside the dorm', zh: '宿舍内禁止拍照或录像' },
      { th: 'กรุณาเคารพความเป็นส่วนตัวของผู้เข้าพักท่านอื่น', en: 'Please respect other guests’ privacy', zh: '请尊重其他住客的隐私' },
      { th: 'แท็กเราบน Instagram: @sannstayhatyai', en: 'Tag us on Instagram: @sannstayhatyai', zh: '欢迎在 Instagram 标记我们：@sannstayhatyai' },
    ],
  },
  {
    icon: '🎧',
    title: { th: 'ต้องการอะไร ทักได้ตลอด 24 ชม.', en: 'Need anything? We’re here 24/7', zh: '需要协助？我们 24 小时为您服务' },
    items: [
      { th: 'หากต้องการความช่วยเหลือระหว่างเข้าพัก สามารถส่งข้อความหาเราได้ตลอดเลยนะครับ', en: 'Message us anytime — we’re always just a tap away', zh: '随时与我们联系，一键即可找到我们' },
    ],
  },
]
