/*
  NowN Hostel: one place for the facts the website and the booking engine use.
  Values marked TODO are placeholders for the mockup. Confirm them with the owner before launch.
*/
window.NOWN = {
  name: 'NowN Hostel',
  tagline: 'Stay • Live • Enjoy',
  currency: 'THB',
  address: { en: '86 Thai Arkarn Road, Hat Yai, Songkhla 90110', th: '86 ถนนไทยอาคาร อ.หาดใหญ่ จ.สงขลา 90110' },
  city: { en: 'Hat Yai', th: 'หาดใหญ่' },
  mapUrl: 'https://maps.app.goo.gl/qkKsiDAAfETHeKnNA',
  phone: '087 475 3844',
  email: 'Nownhostel.hatyai@gmail.com',
  checkInFrom: '14:00',                // TODO: confirm
  checkOutBy: '12:00',                 // TODO: confirm
  maxNights: 30,
  // The real booking engine (Mounta PMS), at NowN's short address on the Mounta app.
  bookingUrl: 'https://app.mounta.co/nownhostel',
  // Live availability and prices for the calendar on the home page (public API of the same app).
  apiBase: 'https://app.mounta.co/api/public/nown',
  // One rate plan for now. Add more (for example non refundable) here when the owner sets them.
  ratePlan: { en: 'Flexible rate', th: 'ราคายืดหยุ่น' },

  // Two room types: beds in the 12 bed mixed dorm, and double rooms with a shared bathroom.
  rooms: [
    {
      id: 'bunk',
      code: 'dorm',         // room type code in Mounta PMS
      units: 12,            // sold per bed
      unitKind: 'bed',
      maxGuests: 1,
      price: 299,           // from owner
      priceConfirmed: true,
      image: 'room-dorm.jpg',
      gallery: ['room-dorm.jpg', 'bathroom.jpg', 'lobby.jpg'],
      desc: { en: 'Your own bed in a 12 bed mixed dorm. Each bed has its own reading light and shelf, with a storage basket underneath.', th: 'เตียงของคุณเองในดอร์มรวม 12 เตียง ทุกเตียงมีไฟอ่านหนังสือและชั้นวางของ มีตะกร้าเก็บของใต้เตียง' },
      amenities: ['wifi', 'ac', 'shower'],
      size: { en: '6 bunk beds, 12 beds', th: 'เตียงสองชั้น 6 ชุด รวม 12 เตียง' },
      bed: { en: 'Single bunk bed', th: 'เตียงเดี่ยวสองชั้น' },
      bath: { en: 'Shared bathroom', th: 'ห้องน้ำรวม' }
    },
    {
      id: 'shared',
      code: 'standard-shared',
      units: 2,
      unitKind: 'room',
      maxGuests: 2,
      price: 499,           // from owner
      priceConfirmed: true,
      image: 'room-double.jpg',
      gallery: ['room-double.jpg', 'bathroom.jpg', 'reception.jpg'],
      desc: { en: 'A private room with a 5 ft bed for one or two guests. Clean shared bathrooms are a few steps away.', th: 'ห้องส่วนตัวเตียง 5 ฟุต พักได้ 1 ถึง 2 คน ห้องน้ำรวมสะอาดอยู่ใกล้ห้อง' },
      amenities: ['wifi', 'ac', 'shower'],
      size: { en: '2 rooms', th: '2 ห้อง' },
      bed: { en: '5 ft double bed', th: 'เตียงคู่ 5 ฟุต' },
      bath: { en: 'Shared bathroom', th: 'ห้องน้ำรวม' }
    }
  ],

  // Around the hostel. TODO: confirm names and add walking or driving times with the owner.
  nearby: {
    eat: [
      { art: 'market', en: 'Kim Yong Market', th: 'ตลาดกิมหยง', note: { en: 'Snacks, dried goods, local sweets', th: 'ของกิน ของแห้ง ขนมพื้นเมือง' } },
      { art: 'night', en: 'Asean Night Bazaar', th: 'ตลาดนัดอาเซียนไนท์บาซาร์', note: { en: 'Evening street food and shopping', th: 'สตรีทฟู้ดและช้อปปิ้งตอนเย็น' } },
      { art: 'dim', en: 'Dim sum breakfast in the Niphat Uthit area', th: 'ติ่มซำมื้อเช้า ย่านถนนนิพัทธ์อุทิศ', note: { en: 'A Hat Yai morning classic', th: 'มื้อเช้าสไตล์หาดใหญ่' } }
    ],
    see: [
      { art: 'park', en: 'Hat Yai Municipal Park', th: 'สวนสาธารณะเทศบาลนครหาดใหญ่', note: { en: 'Cable car and city views', th: 'กระเช้าลอยฟ้าและวิวเมือง' } },
      { art: 'station', en: 'Hat Yai Junction railway station', th: 'สถานีรถไฟชุมทางหาดใหญ่', note: { en: 'Trains north to Bangkok and south to Malaysia', th: 'รถไฟขึ้นกรุงเทพฯ และลงมาเลเซีย' } },
      { art: 'beach', en: 'Songkhla old town and Samila Beach', th: 'เมืองเก่าสงขลาและหาดสมิหลา', note: { en: 'An easy half day trip', th: 'ไปเที่ยวครึ่งวันได้สบาย' } }
    ]
  }
};
