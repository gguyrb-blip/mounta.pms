// lib/hatyai-rules — the house rules for SANN Stay Hatyai.
//
// Separate from thungsao-rules because the two places are not the same kind of
// stay and the rules that matter are different ones. Thungsao's signage is
// written for strangers sharing a building: the male dormitory, the shared
// kitchen, phone calls taken out of the bunk room after 22:00. Hat Yai is one
// party with a whole four-bedroom house to themselves — nobody to be quiet FOR
// indoors, no shared spaces to negotiate. What replaces all that is the street
// outside: it is a residential soi, the neighbours are permanent, and the
// parking is theirs as much as ours.
//
// Types are shared with thungsao-rules so the stay pass renders either set
// through the same component and neither can drift into its own markup.
import type { RuleSection, RuleText } from '@/lib/thungsao-rules'
import { EXTRA_PARKING_THB } from '@/lib/hatyai-parking'
import { BRAND_NAME } from '@/lib/brand'

export const HATYAI_WELCOME: RuleText = {
  th: `ยินดีต้อนรับสู่ ${BRAND_NAME} — บ้านทั้งหลังนี้เป็นของท่านตลอดการเข้าพัก ขอให้พักผ่อนอย่างเต็มที่เหมือนอยู่บ้านตัวเองนะครับ รบกวนอ่านข้อแนะนำสั้น ๆ ด้านล่างก่อนเข้าพัก`,
  en: `Welcome to ${BRAND_NAME} — the whole house is yours for your stay, so please make yourself at home. A few short notes before you settle in.`,
  zh: `欢迎入住 ${BRAND_NAME}——整栋房子在您入住期间都属于您，请把这里当成自己家。入住前请先看几点简要说明。`,
}

/**
 * Check-in and check-out times are passed in rather than written here.
 *
 * They are a property setting staff can change, and the stay pass prints them
 * at the top of the same screen — a second copy typed into these rules would
 * eventually contradict the card two inches above it, and a guest reading two
 * different check-out times believes the earlier one.
 */
export function hatyaiRules(checkInTime: string, checkOutTime: string): RuleSection[] {
  return [
    {
      icon: '🕒',
      title: { th: 'เช็คอิน — เช็คเอาท์', en: 'Check-in & check-out', zh: '入住与退房' },
      items: [
        { th: `เช็คอิน ${checkInTime} เป็นต้นไป`, en: `Check-in from ${checkInTime}`, zh: `入住时间：${checkInTime} 起` },
        { th: `เช็คเอาท์ ก่อน ${checkOutTime} น.`, en: `Check-out before ${checkOutTime}`, zh: `退房时间：${checkOutTime} 前` },
      ],
      note: {
        th: 'หากต้องการเช็คอินก่อนเวลา หรือเช็คเอาท์เลท สามารถแจ้งเราไว้ล่วงหน้าได้เลยนะครับ เราจะพยายามช่วยดูให้เท่าที่สามารถทำได้',
        en: 'Need early check-in or late check-out? Just let us know in advance — we’ll do our best to accommodate.',
        zh: '需要提前入住或延迟退房？请提前告知我们，我们会尽力为您安排。',
      },
    },
    {
      icon: '🔐',
      title: { th: 'การเข้าบ้าน', en: 'Getting in', zh: '进入方式' },
      items: [
        { th: 'ทำเช็คอินออนไลน์ได้ตั้งแต่ 1 วันก่อนวันเข้าพัก เพื่อรับรหัสประตู', en: 'Complete online check-in from one day before arrival to receive your door code', zh: '最早可于入住前一天完成线上登记，即可获得大门密码' },
        { th: 'วางฝ่ามือบนแป้นกดให้ไฟติดก่อน แล้วกดรหัส ปิดท้ายด้วยปุ่ม # ที่มุมขวาล่าง', en: 'Place your palm on the keypad to wake it, then enter your code and press # — the key in the bottom-right corner', zh: '先将手掌贴在键盘上唤醒屏幕，再输入密码，最后按右下角的 # 键' },
        { th: 'คีย์การ์ดและกุญแจประตูรั้วอยู่ในกล่องกุญแจ ด้านขวามือหน้าบ้าน', en: 'The key card and outer gate key are in the lockbox on the right at the front of the house', zh: '门禁卡和外门钥匙放在屋前右侧的钥匙盒内' },
        { th: 'รหัสจะหมดอายุอัตโนมัติเมื่อถึงเวลาเช็คเอาท์', en: 'Your code expires automatically at check-out time', zh: '密码将在退房时间自动失效' },
        { th: 'เก็บรหัสเป็นความลับ — ห้ามแชร์ให้คนนอก', en: 'Keep your code private — please don’t share it with anyone outside your party', zh: '请勿将密码分享给同行以外的任何人' },
      ],
      note: {
        th: 'ประตูล็อกอัตโนมัติเมื่อปิด แต่เพื่อความแน่ใจ รบกวนยกมือจับขึ้นและลองผลักเบา ๆ อีกครั้งก่อนออกจากบ้าน',
        en: 'The door locks itself when closed, but please lift the handle and give it a gentle push to be sure before you leave.',
        zh: '房门关上后会自动上锁，但离开前请抬起把手并轻推确认。',
      },
    },
    {
      icon: '🏠',
      title: { th: 'บ้านทั้งหลังเป็นของท่าน', en: 'The whole house is yours', zh: '整栋房子归您使用' },
      items: [
        { th: 'ทั้ง 4 ห้องนอนและทุกพื้นที่ในบ้านเป็นของท่านตลอดการเข้าพัก ไม่มีผู้เข้าพักท่านอื่น', en: 'All four bedrooms and every space in the house are yours for the stay — no other guests', zh: '入住期间四间卧室及全屋空间均归您使用，不会有其他客人' },
        { th: 'ไม่อนุญาตให้มีผู้เข้าพักค้างคืนเพิ่มเติมนอกเหนือจากจำนวนที่จองไว้', en: 'No overnight guests beyond the number on your booking', zh: '不得超出预订人数留宿' },
        { th: 'ผู้เข้าพักที่ไม่ได้ลงทะเบียนจะถูกคิดค่าบริการเต็มราคาต่อคืน', en: 'Unregistered guests are charged at the full nightly rate', zh: '未登记的住客将按全额房价收费' },
      ],
      note: {
        th: 'ทุกท่านที่ค้างคืนต้องลงทะเบียนตามกฎหมาย — ชาวต่างชาติต้องแจ้ง ตม.30 และคนไทยต้องลงทะเบียนผู้พักตาม พ.ร.บ. โรงแรม',
        en: 'Everyone staying overnight must be registered by law — TM.30 for foreign guests, the guest register under the Hotel Act for Thai guests.',
        zh: '所有过夜住客均须依法登记——外籍客人需申报 TM.30，泰籍客人依《旅馆法》登记。',
      },
    },
    {
      icon: '🚭',
      title: { th: 'ห้ามสูบบุหรี่', en: 'No smoking', zh: '禁止吸烟' },
      items: [
        { th: 'ห้ามสูบบุหรี่ทุกชนิดภายในบ้าน รวมถึงบุหรี่ไฟฟ้า', en: 'No smoking of any kind inside the house, vaping included', zh: '屋内禁止吸烟，包括电子烟' },
        { th: 'อนุญาตให้สูบนอกบ้านเท่านั้น', en: 'Outside only, please', zh: '如需吸烟请到屋外' },
      ],
      note: {
        th: 'หากมีกลิ่นบุหรี่จะมีค่าทำความสะอาดพิเศษ และส่งผลกระทบต่อผู้เข้าพักท่านถัดไป',
        en: 'Smoke smell means a special cleaning charge, and it carries over to the next guests.',
        zh: '若留有烟味将收取额外清洁费，也会影响下一位住客。',
      },
    },
    {
      icon: '🐾',
      title: { th: 'ไม่รับสัตว์เลี้ยง', en: 'No pets', zh: '谢绝宠物' },
      items: [
        { th: 'ขออภัยนะครับ ที่พักไม่อนุญาตให้นำสัตว์เลี้ยงเข้าพัก', en: 'We’re sorry — pets cannot be accommodated', zh: '很抱歉，本住所不接待宠物' },
        { th: 'เพื่อรักษาความสะอาดและความสบายสำหรับแขกท่านถัดไป', en: 'It keeps the house clean and comfortable for the guests after you', zh: '以便为下一位住客保持整洁舒适' },
      ],
    },
    {
      icon: '🎉',
      title: { th: 'เสียงรบกวนและงานเลี้ยง', en: 'Noise & parties', zh: '噪音与聚会' },
      items: [
        // Not "quiet for the other guests" — there are none. The reason is the
        // soi, and saying so is what makes the rule land.
        { th: 'บ้านอยู่ในย่านที่พักอาศัย มีเพื่อนบ้านอยู่ติดกัน หลัง 22:00 น. รบกวนลดเสียงลงด้วยนะครับ', en: 'This is a residential street with neighbours on either side — please keep the noise down after 22:00', zh: '本处位于住宅区，两侧皆有邻居——22:00 后请降低音量' },
        { th: 'ไม่อนุญาตให้จัดปาร์ตี้ หรืองานอีเวนต์ในบ้าน', en: 'No parties or events at the house', zh: '不得在此举办派对或活动' },
        { th: 'รบกวนเบาเสียงบริเวณหน้าบ้านและประตูรั้วในเวลากลางคืน', en: 'Please keep it quiet at the front of the house and at the gate at night', zh: '夜间在屋前及门口请保持安静' },
        { th: 'ปิดแอร์ พัดลม และไฟทุกครั้งที่ออกจากบ้าน', en: 'Turn off the air conditioning, fans and lights whenever you go out', zh: '外出时请关闭空调、风扇和灯' },
      ],
    },
    {
      icon: '🔒',
      title: { th: 'ของมีค่า', en: 'Valuables', zh: '贵重物品' },
      items: [
        { th: 'โปรดรับผิดชอบต่อทรัพย์สินของท่าน หากสูญหายทางที่พักจะไม่รับผิดชอบ',
          en: 'Please take responsibility for your own belongings. The property is not responsible for items that go missing.',
          zh: '请自行负责保管您的财物。物品如有遗失，本住宿不承担责任。' },
      ],
    },
    {
      icon: '🅿️',
      title: { th: 'ที่จอดรถ', en: 'Parking', zh: '停车' },
      items: [
        { th: 'การเข้าพักมีที่จอดรถสำรองให้ 1 คัน ห่างจากบ้านประมาณ 200 เมตร', en: 'Your stay includes one reserved parking space, about 200 m from the house', zh: '入住含预留车位 1 个，距住宿约 200 公尺' },
        { th: 'กุญแจที่จอดรถอยู่ในบ้าน หลังตู้เย็น ติดกับพวงกุญแจการ์ตูนนารูโตะ', en: 'The parking key is inside the house, behind the refrigerator, on a Naruto cartoon keychain', zh: '车位钥匙在屋内冰箱后方，挂在火影忍者卡通钥匙圈上' },
        { th: `หากต้องการที่จอดเพิ่ม คันละ ${EXTRA_PARKING_THB} บาทต่อคืน แจ้งได้ในแบบฟอร์มเช็คอิน`, en: `Additional parking is THB ${EXTRA_PARKING_THB} per car per night — book it on the check-in form`, zh: `加订车位每辆每晚 ${EXTRA_PARKING_THB} 铢，可在入住表单中预订` },
      ],
      note: {
        th: 'จอดรถเสร็จแล้ว รบกวนปิดและล็อกประตูที่จอดรถทุกครั้งนะครับ 🤍',
        en: 'After parking, please close and lock the parking gate every time 🤍',
        zh: '停好车后，请务必每次关闭并锁好停车场门 🤍',
      },
    },
    {
      icon: '📦',
      title: { th: 'ก่อนเช็คเอาท์', en: 'Before you check out', zh: '退房前' },
      items: [
        { th: 'คืนคีย์การ์ดและกุญแจประตูรั้วเข้ากล่องกุญแจ', en: 'Return the key card and the outer gate key to the lockbox', zh: '将门禁卡和外门钥匙放回钥匙盒' },
        { th: 'ปิดแอร์ ไฟ และเครื่องใช้ไฟฟ้าทุกชิ้น', en: 'Turn off the air conditioning, the lights and every appliance', zh: '关闭空调、灯具及所有电器' },
        { th: 'มัดปากถุงขยะให้เรียบร้อย แล้ววางไว้ใกล้เสาไฟฟ้าหน้าบ้าน — รถเก็บขยะมาทุกคืน', en: 'Tie up the rubbish bags and leave them by the electricity pole out front — collection is nightly', zh: '请将垃圾袋扎好，放在屋前电线杆旁——每晚都有人收取' },
      ],
      note: {
        th: 'ช่วยให้เราเตรียมบ้านสำหรับผู้เข้าพักท่านต่อไปได้ทันเวลา ขอบคุณมากครับ 🤍',
        en: 'It gives us the time we need to get the house ready for the next guests. Thank you 🤍',
        zh: '这能让我们及时为下一位住客整理好房子，非常感谢 🤍',
      },
    },
  ]
}
