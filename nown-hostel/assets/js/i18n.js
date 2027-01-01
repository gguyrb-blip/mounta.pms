/* Two languages: English and Thai. Elements carry data-i18n="key" (text), data-i18n-html (markup), data-i18n-ph (placeholder) or data-i18n-aria (aria-label). */
(function () {
  const C = window.NOWN;
  const D = {
    en: {
      skip: 'Skip to content',
      'nav.rooms': 'Rooms', 'nav.facilities': 'Facilities', 'nav.location': 'Location', 'nav.faq': 'FAQ', 'nav.book': 'Book now',
      'nav.menu': 'Open menu', 'nav.close': 'Close menu', 'nav.home': 'Home',
      mock: 'Mockup images and sample content. Replace before launch.',

      'hero.eyebrow': 'Small hostel in Hat Yai, 15 units only',
      'hero.title': 'A quiet bed in Hat Yai<br>from 299 baht',
      'hero.sub': 'A small hostel with 12 dorm beds and three private rooms with a 5 ft bed. Book direct with no booking fee.',
      'hero.proof': '12 dorm beds and 3 private rooms. Never a crowd of 40 in one room.',
      'search.in': 'Check in', 'search.out': 'Check out', 'search.guests': 'Guests', 'search.cta': 'Check availability',
      'search.err.dates': 'Choose a check out date after check in.',
      'search.err.past': 'Check in cannot be in the past.',
      'search.err.long': 'Stays are limited to {n} nights. For longer stays, contact us.',

      'rooms.eyebrow': 'Rooms', 'rooms.title': 'Three ways to stay',
      'rooms.sub': 'Pick a bed in the dorm, or a room of your own with a 5 ft bed.',
      'room.bunk': 'Bed in Mixed Dormitory Room', 'room.shared': 'Double Room with Shared Bathroom', 'room.private': 'Standard room, private bathroom',
      'room.bunk.desc': 'A bed of your own in a 12 bed dorm, with a curtain, reading light and power socket.',
      'room.shared.desc': 'A private room with a 5 ft bed for one or two. Bathrooms are just down the hall.',
      'room.private.desc': 'Our only room with its own bathroom. The quietest way to stay at NowN.',
      'room.from': 'from', 'room.night': '/ night', 'room.perbed': '/ bed / night', 'room.sample': 'Sample price',
      'room.upto': 'Up to {n} guests', 'room.upto1': '1 guest per bed', 'room.book': 'Book this room',

      'tag.text': 'Stay in the heart of Hat Yai. Live like a local. Enjoy every day of the trip.',

      'fac.eyebrow': 'Facilities', 'fac.title': 'What every guest gets',
      'fac.curtain': 'Privacy curtain', 'fac.curtain.d': 'Every bunk has its own curtain, light and socket.',
      'fac.locker': 'Personal locker', 'fac.locker.d': 'A locker for each dorm bed. Bring a padlock or borrow one.',
      'fac.wifi': 'Fast wifi', 'fac.wifi.d': 'Works in every room and in the lounge.',
      'fac.ac': 'Air conditioning', 'fac.ac.d': 'In every room and dorm, day and night.',
      'fac.shower': 'Hot showers', 'fac.shower.d': 'Clean bathrooms, cleaned twice a day.',
      'fac.lounge': 'Lounge and coffee', 'fac.lounge.d': 'Free coffee and tea in the common area.',
      'fac.note': 'Facility list is a draft for the mockup. Confirm with the hostel.',

      'how.eyebrow': 'How to book', 'how.title': 'Booked in three steps',
      'how.1': 'Pick your dates', 'how.1.d': 'See live availability for all 15 units.',
      'how.2': 'Choose a bed or room', 'how.2.d': 'Mix dorm beds and rooms in one booking.',
      'how.3': 'Get your confirmation', 'how.3.d': 'Pay at the hostel or by PromptPay. Your booking code arrives at once.',

      'loc.eyebrow': 'Location', 'loc.title': 'In the Thai Arkarn area of Hat Yai', 'loc.open': 'Open in Google Maps', 'loc.area': 'Thai Arkarn, Hat Yai',
      'loc.address': 'Address', 'loc.contact': 'Contact', 'loc.hours': 'Check in from {in}, check out by {out}',
      'loc.map': 'Map goes here once the address is confirmed',

      'faq.eyebrow': 'FAQ', 'faq.title': 'Before you book',
      'faq.q1': 'What time is check in and check out?', 'faq.a1': 'Check in from {in}. Check out by {out}. We can keep your bags if you arrive early or leave late.',
      'faq.q2': 'How do I pay?', 'faq.a2': 'Pay in cash or by PromptPay when you arrive, or pay by PromptPay right after booking.',
      'faq.q3': 'Can I cancel?', 'faq.a3': 'Free cancellation up to 48 hours before check in. After that, the first night is charged. (Draft policy, to confirm.)',
      'faq.q4': 'Is the dorm mixed?', 'faq.a4': 'Yes. The dorm is mixed. If you prefer privacy, book a double room.',
      'faq.q5': 'Are towels included?', 'faq.a5': 'Bed linen is included. Towels can be rented at the front desk.',
      'faq.q6': 'Can two people share a double room?', 'faq.a6': 'Yes. Every double room sleeps two on a 5 ft bed. The bathroom is shared.',
      'faq.q7': 'Do I need to show ID?', 'faq.a7': 'Yes. Thai law requires a passport or Thai ID card for every guest at check in.',

      'cta.title': 'Your bed is waiting', 'cta.sub': 'Only 15 units, so weekends fill up early.',
      'foot.policies': 'Policies', 'foot.privacy': 'Privacy', 'foot.terms': 'Booking terms', 'foot.rights': 'All rights reserved.',
      'foot.powered': 'Powered by',

      /* booking engine */
      'bk.title': 'Book your stay', 'bk.back': 'Back to website',
      'bk.step1': 'Dates', 'bk.step2': 'Rooms', 'bk.step3': 'Details', 'bk.step4': 'Payment', 'bk.step5': 'Done',
      'bk.change': 'Change', 'bk.nights': '{n} nights', 'bk.night1': '1 night', 'bk.guests': '{n} guests', 'bk.guest1': '1 guest',
      'bk.avail': '{n} left', 'bk.soldout': 'Sold out for these dates', 'bk.last': 'Last one',
      'bk.bed': 'bed', 'bk.beds': 'beds', 'bk.room': 'room', 'bk.rooms': 'rooms',
      'bk.empty.title': 'Nothing left for these dates', 'bk.empty.d': 'Try moving your dates by a day or two. Weekends fill up first.',
      'bk.summary': 'Your stay', 'bk.total': 'Total', 'bk.nothing': 'No beds or rooms chosen yet.',
      'bk.cap': 'Your selection sleeps {c}. Add space for {g} guests.',
      'bk.continue': 'Continue', 'bk.back2': 'Back',
      'bk.f.first': 'First name', 'bk.f.last': 'Last name', 'bk.f.email': 'Email', 'bk.f.phone': 'Phone',
      'bk.f.country': 'Nationality', 'bk.f.arrival': 'Arrival time', 'bk.f.note': 'Requests (optional)',
      'bk.f.note.ph': 'Late arrival, lower bunk, anything we should know',
      'bk.f.agree': 'I agree to the booking terms and the cancellation policy.',
      'bk.err.req': 'Fill in this field.', 'bk.err.email': 'Enter an email like name@example.com.',
      'bk.err.phone': 'Enter a phone number with at least 9 digits.', 'bk.err.agree': 'Tick the box to accept the terms.',
      'bk.pay.title': 'How would you like to pay?',
      'bk.pay.hostel': 'Pay at the hostel', 'bk.pay.hostel.d': 'Cash or PromptPay when you check in. Nothing to pay now.',
      'bk.pay.pp': 'PromptPay now', 'bk.pay.pp.d': 'Scan a QR code with any Thai banking app.',
      'bk.pay.card': 'Credit or debit card', 'bk.pay.card.d': 'Coming soon. Online card payment connects after launch.',
      'bk.pay.qr': 'Demo QR. No real payment is taken in this mockup.',
      'bk.confirm': 'Confirm booking', 'bk.confirming': 'Confirming',
      'bk.done.title': 'Booking confirmed', 'bk.done.d': 'We sent the details to {email}. Show this code when you check in.',
      'bk.done.code': 'Booking code', 'bk.done.new': 'Make another booking', 'bk.done.home': 'Back to website',
      'bk.done.payhostel': 'Pay {amt} at the hostel when you check in.', 'bk.done.paid': 'PromptPay payment of {amt} marked as sent (demo).',
      'bk.demo': 'Demo booking engine. Availability is simulated and bookings are saved only in this browser.',

      'nf.title': 'This page checked out early', 'nf.d': 'The link may be old or mistyped. Head back and pick your dates from the home page.', 'nf.home': 'Back to home'
    },
    th: {
      skip: 'ข้ามไปที่เนื้อหา',
      'nav.rooms': 'ห้องพัก', 'nav.facilities': 'สิ่งอำนวยความสะดวก', 'nav.location': 'ที่ตั้ง', 'nav.faq': 'คำถามที่พบบ่อย', 'nav.book': 'จองเลย',
      'nav.menu': 'เปิดเมนู', 'nav.close': 'ปิดเมนู', 'nav.home': 'หน้าแรก',
      mock: 'รูปภาพและเนื้อหาเป็นตัวอย่าง (Mockup) เปลี่ยนก่อนเปิดใช้งานจริง',

      'hero.eyebrow': 'โฮสเทลเล็ก ๆ ในหาดใหญ่ เพียง 15 ยูนิต',
      'hero.title': 'นอนสบายกลางหาดใหญ่<br>เริ่มต้น 299 บาท',
      'hero.sub': 'โฮสเทลเล็ก ๆ มีเตียงดอร์ม 12 เตียง และห้องส่วนตัวเตียง 5 ฟุตอีก 3 ห้อง จองตรงกับเรา ไม่มีค่าธรรมเนียมการจอง',
      'hero.proof': 'ดอร์ม 12 เตียง และห้องส่วนตัว 3 ห้อง ไม่ต้องนอนรวมกับคนอีก 40 คน',
      'search.in': 'เช็คอิน', 'search.out': 'เช็คเอาท์', 'search.guests': 'ผู้เข้าพัก', 'search.cta': 'ดูห้องว่าง',
      'search.err.dates': 'เลือกวันเช็คเอาท์ให้หลังวันเช็คอิน',
      'search.err.past': 'วันเช็คอินต้องไม่เป็นวันที่ผ่านมาแล้ว',
      'search.err.long': 'จองได้สูงสุด {n} คืน หากต้องการพักนานกว่านี้ กรุณาติดต่อเรา',

      'rooms.eyebrow': 'ห้องพัก', 'rooms.title': 'เลือกพักได้ 3 แบบ',
      'rooms.sub': 'เลือกเตียงในห้องดอร์ม หรือห้องส่วนตัวพร้อมเตียง 5 ฟุต',
      'room.bunk': 'เตียงดอร์มรวม', 'room.shared': 'ห้องเตียงใหญ่ ห้องน้ำรวม', 'room.private': 'ห้องสแตนดาร์ด ห้องน้ำในตัว',
      'room.bunk.desc': 'เตียงของคุณเองในดอร์ม 12 เตียง มีม่านส่วนตัว ไฟอ่านหนังสือ และปลั๊กไฟ',
      'room.shared.desc': 'ห้องส่วนตัวเตียง 5 ฟุต พักได้ 1 ถึง 2 คน ห้องน้ำอยู่ใกล้ห้อง',
      'room.private.desc': 'ห้องเดียวที่มีห้องน้ำในตัว เงียบและเป็นส่วนตัวที่สุดของ NowN',
      'room.from': 'เริ่มต้น', 'room.night': '/ คืน', 'room.perbed': '/ เตียง / คืน', 'room.sample': 'ราคาตัวอย่าง',
      'room.upto': 'พักได้ {n} คน', 'room.upto1': '1 คนต่อเตียง', 'room.book': 'จองห้องนี้',

      'tag.text': 'พักใจกลางหาดใหญ่ ใช้ชีวิตแบบคนท้องถิ่น และสนุกกับทุกวันของการเดินทาง',

      'fac.eyebrow': 'สิ่งอำนวยความสะดวก', 'fac.title': 'ทุกการเข้าพักได้รับ',
      'fac.curtain': 'ม่านส่วนตัว', 'fac.curtain.d': 'ทุกเตียงมีม่าน ไฟ และปลั๊กไฟของตัวเอง',
      'fac.locker': 'ล็อกเกอร์ส่วนตัว', 'fac.locker.d': 'ล็อกเกอร์ประจำทุกเตียงดอร์ม นำกุญแจมาเองหรือยืมได้',
      'fac.wifi': 'Wifi แรง', 'fac.wifi.d': 'ใช้ได้ทุกห้องและในห้องนั่งเล่น',
      'fac.ac': 'เครื่องปรับอากาศ', 'fac.ac.d': 'ทุกห้องและดอร์ม ตลอดทั้งวัน',
      'fac.shower': 'น้ำอุ่น', 'fac.shower.d': 'ห้องน้ำสะอาด ทำความสะอาดวันละ 2 รอบ',
      'fac.lounge': 'ห้องนั่งเล่นและกาแฟ', 'fac.lounge.d': 'กาแฟและชาฟรีในพื้นที่ส่วนกลาง',
      'fac.note': 'รายการสิ่งอำนวยความสะดวกเป็นฉบับร่างสำหรับ Mockup กรุณายืนยันกับโฮสเทล',

      'how.eyebrow': 'วิธีจอง', 'how.title': 'จองเสร็จใน 3 ขั้นตอน',
      'how.1': 'เลือกวันเข้าพัก', 'how.1.d': 'ดูห้องว่างแบบเรียลไทม์ทั้ง 15 ยูนิต',
      'how.2': 'เลือกเตียงหรือห้อง', 'how.2.d': 'จองเตียงดอร์มและห้องพักรวมในการจองเดียวได้',
      'how.3': 'รับการยืนยัน', 'how.3.d': 'ชำระที่โฮสเทลหรือผ่าน PromptPay ได้รับรหัสการจองทันที',

      'loc.eyebrow': 'ที่ตั้ง', 'loc.title': 'ย่านไทยอาคาร ใจกลางหาดใหญ่', 'loc.open': 'เปิดใน Google Maps', 'loc.area': 'ย่านไทยอาคาร หาดใหญ่',
      'loc.address': 'ที่อยู่', 'loc.contact': 'ติดต่อ', 'loc.hours': 'เช็คอินตั้งแต่ {in} เช็คเอาท์ก่อน {out}',
      'loc.map': 'แผนที่จะแสดงที่นี่เมื่อยืนยันที่อยู่แล้ว',

      'faq.eyebrow': 'คำถามที่พบบ่อย', 'faq.title': 'ก่อนจอง',
      'faq.q1': 'เช็คอินและเช็คเอาท์กี่โมง', 'faq.a1': 'เช็คอินตั้งแต่ {in} เช็คเอาท์ก่อน {out} หากมาถึงก่อนหรือออกช้า ฝากกระเป๋าไว้กับเราได้',
      'faq.q2': 'ชำระเงินอย่างไร', 'faq.a2': 'ชำระด้วยเงินสดหรือ PromptPay เมื่อมาถึง หรือชำระผ่าน PromptPay ทันทีหลังจอง',
      'faq.q3': 'ยกเลิกการจองได้ไหม', 'faq.a3': 'ยกเลิกฟรีก่อนวันเช็คอิน 48 ชั่วโมง หลังจากนั้นคิดค่าห้องคืนแรก (นโยบายฉบับร่าง รอยืนยัน)',
      'faq.q4': 'ห้องดอร์มเป็นแบบรวมชายหญิงไหม', 'faq.a4': 'ใช่ ดอร์มเป็นแบบรวมชายหญิง หากต้องการความเป็นส่วนตัว เลือกจองห้องเตียงใหญ่ได้',
      'faq.q5': 'มีผ้าเช็ดตัวให้ไหม', 'faq.a5': 'มีชุดเครื่องนอนให้ ผ้าเช็ดตัวเช่าได้ที่เคาน์เตอร์',
      'faq.q6': 'ห้องเตียงใหญ่พัก 2 คนได้ไหม', 'faq.a6': 'ได้ ทุกห้องมีเตียง 5 ฟุต พักได้ 2 คน ใช้ห้องน้ำรวม',
      'faq.q7': 'ต้องแสดงบัตรประชาชนไหม', 'faq.a7': 'ต้องแสดง ตามกฎหมาย ผู้เข้าพักทุกคนต้องแสดงพาสปอร์ตหรือบัตรประชาชนตอนเช็คอิน',

      'cta.title': 'เตียงของคุณรออยู่', 'cta.sub': 'มีเพียง 15 ยูนิต วันหยุดเต็มเร็ว',
      'foot.policies': 'นโยบาย', 'foot.privacy': 'ความเป็นส่วนตัว', 'foot.terms': 'เงื่อนไขการจอง', 'foot.rights': 'สงวนลิขสิทธิ์',
      'foot.powered': 'Powered by',

      'bk.title': 'จองที่พัก', 'bk.back': 'กลับไปหน้าเว็บไซต์',
      'bk.step1': 'วันที่', 'bk.step2': 'ห้องพัก', 'bk.step3': 'ข้อมูล', 'bk.step4': 'ชำระเงิน', 'bk.step5': 'เสร็จสิ้น',
      'bk.change': 'แก้ไข', 'bk.nights': '{n} คืน', 'bk.night1': '1 คืน', 'bk.guests': '{n} คน', 'bk.guest1': '1 คน',
      'bk.avail': 'เหลือ {n}', 'bk.soldout': 'เต็มในวันที่เลือก', 'bk.last': 'เหลือ 1 สุดท้าย',
      'bk.bed': 'เตียง', 'bk.beds': 'เตียง', 'bk.room': 'ห้อง', 'bk.rooms': 'ห้อง',
      'bk.empty.title': 'ไม่มีห้องว่างในวันที่เลือก', 'bk.empty.d': 'ลองเลื่อนวันเข้าพัก 1 ถึง 2 วัน วันหยุดมักเต็มก่อน',
      'bk.summary': 'การเข้าพักของคุณ', 'bk.total': 'ยอดรวม', 'bk.nothing': 'ยังไม่ได้เลือกเตียงหรือห้อง',
      'bk.cap': 'ที่เลือกไว้พักได้ {c} คน กรุณาเลือกเพิ่มให้พอสำหรับ {g} คน',
      'bk.continue': 'ถัดไป', 'bk.back2': 'ย้อนกลับ',
      'bk.f.first': 'ชื่อ', 'bk.f.last': 'นามสกุล', 'bk.f.email': 'อีเมล', 'bk.f.phone': 'เบอร์โทร',
      'bk.f.country': 'สัญชาติ', 'bk.f.arrival': 'เวลาที่จะมาถึง', 'bk.f.note': 'คำขอพิเศษ (ไม่บังคับ)',
      'bk.f.note.ph': 'มาถึงดึก ขอเตียงชั้นล่าง หรือเรื่องอื่นที่ควรรู้',
      'bk.f.agree': 'ฉันยอมรับเงื่อนไขการจองและนโยบายการยกเลิก',
      'bk.err.req': 'กรุณากรอกช่องนี้', 'bk.err.email': 'กรอกอีเมลให้ถูกรูปแบบ เช่น name@example.com',
      'bk.err.phone': 'กรอกเบอร์โทรอย่างน้อย 9 หลัก', 'bk.err.agree': 'กรุณายอมรับเงื่อนไข',
      'bk.pay.title': 'เลือกวิธีชำระเงิน',
      'bk.pay.hostel': 'ชำระที่โฮสเทล', 'bk.pay.hostel.d': 'เงินสดหรือ PromptPay ตอนเช็คอิน ยังไม่ต้องจ่ายตอนนี้',
      'bk.pay.pp': 'PromptPay ตอนนี้', 'bk.pay.pp.d': 'สแกน QR ด้วยแอปธนาคารใดก็ได้',
      'bk.pay.card': 'บัตรเครดิตหรือเดบิต', 'bk.pay.card.d': 'เร็ว ๆ นี้ เชื่อมต่อการชำระด้วยบัตรหลังเปิดใช้งาน',
      'bk.pay.qr': 'QR ตัวอย่าง ไม่มีการเก็บเงินจริงใน Mockup นี้',
      'bk.confirm': 'ยืนยันการจอง', 'bk.confirming': 'กำลังยืนยัน',
      'bk.done.title': 'ยืนยันการจองแล้ว', 'bk.done.d': 'เราส่งรายละเอียดไปที่ {email} แล้ว แสดงรหัสนี้ตอนเช็คอิน',
      'bk.done.code': 'รหัสการจอง', 'bk.done.new': 'จองเพิ่มอีก', 'bk.done.home': 'กลับไปหน้าเว็บไซต์',
      'bk.done.payhostel': 'ชำระ {amt} ที่โฮสเทลตอนเช็คอิน', 'bk.done.paid': 'บันทึกการชำระ PromptPay {amt} แล้ว (ตัวอย่าง)',
      'bk.demo': 'ระบบจองตัวอย่าง ห้องว่างเป็นข้อมูลจำลอง และการจองถูกบันทึกในเบราว์เซอร์นี้เท่านั้น',

      'nf.title': 'หน้านี้เช็คเอาท์ไปแล้ว', 'nf.d': 'ลิงก์อาจเก่าหรือพิมพ์ผิด กลับไปเลือกวันเข้าพักที่หน้าแรกได้เลย', 'nf.home': 'กลับหน้าแรก'
    }
  };

  let saved = null; try { saved = localStorage.getItem('nown.lang'); } catch (e) { /* storage blocked */ }
  // th.html is the Thai page (/th): always Thai, whatever was chosen before.
  const page = document.documentElement.dataset.page;
  let lang = page === 'th' ? 'th' : saved || ((navigator.language || '').toLowerCase().startsWith('th') ? 'th' : 'en');
  const vars = { in: C.checkInFrom, out: C.checkOutBy, n: C.maxNights };

  function t(key, v) {
    let s = (D[lang] && D[lang][key]) || D.en[key] || key;
    const all = Object.assign({}, vars, v || {});
    return s.replace(/\{(\w+)\}/g, (m, k) => (k in all ? all[k] : m));
  }
  function apply(root) {
    root = root || document;
    document.documentElement.lang = lang;
    root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
    root.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    root.querySelectorAll('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    root.querySelectorAll('[data-i18n-alt]').forEach(el => { el.alt = t(el.dataset.i18nAlt); });
    document.documentElement.classList.remove('swap');
    document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  }
  function set(l) {
    lang = l; try { localStorage.setItem('nown.lang', l); } catch (e) { /* storage blocked */ } apply();
    // Keep the address in step, so a copied link opens in the same language.
    if (page && /^\/(th)?$/.test(location.pathname)) history.replaceState(history.state, '', (l === 'th' ? '/th' : '/') + location.search + location.hash);
    document.dispatchEvent(new CustomEvent('langchange', { detail: l }));
  }
  function L(obj) { return obj ? (obj[lang] || obj.en) : ''; }
  function money(n) { return '฿' + Number(n).toLocaleString('en-US'); }

  function add(x) { Object.keys(x).forEach(l => Object.assign(D[l], x[l])); }
  window.I18N = { t, apply, set, L, money, add, get lang() { return lang; } };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-lang]');
    if (b) set(b.dataset.lang);
  });
})();
