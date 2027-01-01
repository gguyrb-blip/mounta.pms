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

/*
  Room types: names, prices, texts and photos all come from Mounta PMS, menu Rooms and Beds.
  middleware.js puts today's list into the page (NOWN_ROOMS, NOWN_LIVE). rooms.js is only the
  last copy, for when that could not be done; home.js then asks Mounta once more.
*/
window.NOWN.useRooms = function (list) {
  const site = new URL(this.apiBase).origin;
  const photo = (u) => (/^\/(?!\/)/.test(u) ? site + u : /^https:\/\//.test(u) ? u : '');
  const rooms = (Array.isArray(list) ? list : []).filter((r) => r && r.code && r.units > 0).map((r) => {
    const gallery = (r.images || []).map(photo).filter(Boolean);
    return {
      code: r.code, name: r.name, units: r.units, unitKind: r.kind, maxGuests: r.max_guests, price: Number(r.base_price),
      desc: r.description, bed: r.bed, bath: r.bath, gallery: gallery.length ? gallery : ['assets/img/front.jpg']
    };
  });
  if (!rooms.length) return false;
  this.rooms = rooms;
  this.live = { from: Math.min(...rooms.map((r) => r.price)).toLocaleString('en-US') };   // {from} in the texts
  return true;
};
window.NOWN.rooms = [];
window.NOWN.useRooms(window.NOWN_ROOMS);
