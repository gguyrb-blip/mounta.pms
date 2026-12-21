// The amenity catalogue offered per room in Admin → Rooms and rendered on
// sannstay.com/book.
//
// The PMS resolves keys to labels before returning them to the website, so the
// booking engine never keeps its own copy that can drift out of sync — adding an
// amenity here is the only edit needed.
export interface Amenity {
  key: string
  th: string
  en: string
  icon: string
}

export const ROOM_AMENITIES: Amenity[] = [
  { key: 'aircon',           th: 'เครื่องปรับอากาศ',        en: 'Air conditioning',   icon: '❄️' },
  { key: 'wifi',             th: 'Wi-Fi ฟรี',              en: 'Free Wi-Fi',         icon: '📶' },
  { key: 'private_bathroom', th: 'ห้องน้ำในตัว',            en: 'Private bathroom',   icon: '🚿' },
  { key: 'shared_bathroom',  th: 'ห้องน้ำรวม',              en: 'Shared bathroom',    icon: '🚻' },
  { key: 'hot_shower',       th: 'เครื่องทำน้ำอุ่น',         en: 'Hot shower',         icon: '🔥' },
  { key: 'locker',           th: 'ล็อกเกอร์ส่วนตัว',         en: 'Personal locker',    icon: '🔒' },
  { key: 'towel',            th: 'ผ้าเช็ดตัว',              en: 'Towel provided',     icon: '🛁' },
  { key: 'linen',            th: 'ผ้าปูที่นอนสะอาด',         en: 'Fresh linen',        icon: '🛏' },
  { key: 'fridge',           th: 'ตู้เย็น',                 en: 'Fridge',             icon: '🧊' },
  { key: 'tv',               th: 'ทีวี',                   en: 'TV',                 icon: '📺' },
  { key: 'desk',             th: 'โต๊ะทำงาน',               en: 'Work desk',          icon: '🪑' },
  { key: 'wardrobe',         th: 'ตู้เสื้อผ้า',              en: 'Wardrobe',           icon: '👔' },
  { key: 'reading_light',    th: 'ไฟอ่านหนังสือประจำเตียง',  en: 'Reading light',      icon: '💡' },
  { key: 'power_socket',     th: 'ปลั๊กไฟประจำเตียง',        en: 'Bedside power socket', icon: '🔌' },
  { key: 'window',           th: 'หน้าต่าง',                en: 'Window',             icon: '🪟' },
  { key: 'balcony',          th: 'ระเบียง',                 en: 'Balcony',            icon: '🌤' },
  { key: 'kettle',           th: 'กาต้มน้ำ',                en: 'Kettle',             icon: '🫖' },
  { key: 'hairdryer',        th: 'ไดร์เป่าผม',              en: 'Hair dryer',         icon: '💨' },
]

const BY_KEY = new Map(ROOM_AMENITIES.map(a => [a.key, a]))

/** Keep only keys we know, in catalogue order, so the website gets a stable list. */
export function resolveAmenities(keys: unknown): Amenity[] {
  const wanted = new Set(Array.isArray(keys) ? keys.map(String) : [])
  return ROOM_AMENITIES.filter(a => wanted.has(a.key))
}

export const isAmenityKey = (k: string) => BY_KEY.has(k)
