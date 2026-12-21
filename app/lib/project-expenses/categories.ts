// lib/project-expenses/categories — the categories a pre-company expense can
// fall under. Client-safe: the page draws them, the AI is told them, the API
// checks against them.
//
// Why a list of our own instead of the sheet's Category column: that column was
// filled by the LINE bot from whatever it guessed at upload, and the same kind
// of purchase sits under three different names (paint is "Paint / Finishing",
// "Other" and "Door / Window"). The meeting needs one answer per row, and the
// accountant needs those answers to map onto accounts — so the list is short,
// and each entry says what an accountant would do with it.

export interface Category {
  key: string
  label: string
  /** What belongs here — read by the model, shown to admins on hover. */
  hint: string
  /** How the accountant treats it. */
  treatment: 'ค่าใช้จ่ายก่อนดำเนินงาน' | 'ส่วนปรับปรุงอาคารเช่า' | 'สินทรัพย์' | 'สิทธิการเช่า' | 'ค่าใช้จ่ายดำเนินงาน'
  color: string
}

export const CATEGORIES: Category[] = [
  { key: 'lease',      label: 'ค่าเซ้ง / มัดจำตึก',       hint: 'ค่าเซ้ง ค่าสิทธิการเช่า เงินมัดจำตึก/ห้อง', treatment: 'สิทธิการเช่า', color: '#1F5C43' },
  { key: 'rent',       label: 'ค่าเช่ารายเดือน',          hint: 'ค่าเช่าตึก/ห้องรายเดือน', treatment: 'ค่าใช้จ่ายดำเนินงาน', color: '#3E7A5E' },
  { key: 'labor',      label: 'ค่าแรงช่าง / รับเหมา',      hint: 'จ่ายช่างหรือผู้รับเหมา งวดงาน ค่าแรงทาสี เดินไฟ ทำฝ้า ทำผนัง ติดตั้ง', treatment: 'ส่วนปรับปรุงอาคารเช่า', color: '#86B79C' },
  { key: 'material',   label: 'วัสดุก่อสร้าง / ทาสี',      hint: 'สี แปรง ปูน ไม้ ท่อ ประตู วงกบ กระจก ฝ้า วัสดุซ่อมแซม จากไทวัสดุ/โฮมโปร/ร้านวัสดุ', treatment: 'ส่วนปรับปรุงอาคารเช่า', color: '#A9C9B4' },
  { key: 'electrical', label: 'ไฟฟ้า / แอร์ / น้ำอุ่น',    hint: 'แอร์ เครื่องทำน้ำอุ่น สายไฟ ปลั๊ก เบรกเกอร์ โคมไฟ หลอดไฟ พัดลมดูดอากาศ', treatment: 'สินทรัพย์', color: '#E2BE55' },
  { key: 'sanitary',   label: 'สุขภัณฑ์ / ห้องน้ำ',        hint: 'ชักโครก อ่างล้างหน้า ซิงก์ ฝักบัว ก๊อก กระจกห้องน้ำ ชั้นวางในห้องน้ำ', treatment: 'ส่วนปรับปรุงอาคารเช่า', color: '#EBD08A' },
  { key: 'furniture',  label: 'เฟอร์นิเจอร์ / เตียง',      hint: 'เตียง ที่นอน โซฟา โต๊ะ เก้าอี้ ตู้ ชั้นวาง ม่าน ราวแขวน', treatment: 'สินทรัพย์', color: '#C98A1E' },
  { key: 'bedding',    label: 'ผ้าปู / ผ้าเช็ดตัว',        hint: 'ผ้าปูที่นอน ปลอกหมอน ผ้าห่ม ผ้านวม หมอน ผ้าเช็ดตัว มุ้ง', treatment: 'ค่าใช้จ่ายก่อนดำเนินงาน', color: '#D9A35A' },
  { key: 'equipment',  label: 'อุปกรณ์ / ไอที / ความปลอดภัย', hint: 'กล้องวงจรปิด digital doorlock เราเตอร์ wifi ถังดับเพลิง smoke detector ตู้ล็อกเกอร์ เครื่องใช้ไฟฟ้า', treatment: 'สินทรัพย์', color: '#7F77DD' },
  { key: 'decor',      label: 'ตกแต่ง / ป้าย',             hint: 'ของตกแต่ง ต้นไม้ พรม รูปภาพ ป้ายชื่อ โลโก้ สติ๊กเกอร์ งานปักผ้า', treatment: 'ค่าใช้จ่ายก่อนดำเนินงาน', color: '#D4537E' },
  { key: 'supplies',   label: 'ของใช้สิ้นเปลือง',          hint: 'อุปกรณ์ทำความสะอาด amenity ถังขยะ ไม้กวาด ของใช้ในห้องพัก สินค้าสิ้นเปลืองทั่วไป', treatment: 'ค่าใช้จ่ายก่อนดำเนินงาน', color: '#B4B2A9' },
  { key: 'admin',      label: 'จดทะเบียน / ธุรการ',        hint: 'ค่าจดทะเบียนบริษัท ค่าธรรมเนียมราชการ ตรายาง อากร ค่าบริการวิชาชีพ', treatment: 'ค่าใช้จ่ายก่อนดำเนินงาน', color: '#5F5E5A' },
  { key: 'utility',    label: 'ค่าน้ำ / ไฟ / เน็ต',         hint: 'บิลค่าน้ำ ค่าไฟ อินเทอร์เน็ต รายเดือน', treatment: 'ค่าใช้จ่ายดำเนินงาน', color: '#378ADD' },
]

export const CATEGORY_KEYS = CATEGORIES.map(c => c.key)
export const categoryOf = (key: string | null | undefined) => CATEGORIES.find(c => c.key === key) ?? null

/** What the AI said, and what an admin decided, for one row. */
export interface CategoryRecord {
  receipt_id: string
  /** The row's text when the AI read it; a change sends it back to the AI. */
  input_sig: string
  ai_category: string | null
  ai_confidence: 'high' | 'medium' | 'low' | null
  ai_reason: string | null
  model: string | null
  ai_at: string | null
  final_category: string | null
  decided_by: string | null
  decided_at: string | null
}

/** The category to count a row under, or null if nobody can say yet. */
export function effectiveCategory(r: CategoryRecord | undefined): string | null {
  if (!r) return null
  if (r.final_category) return r.final_category
  if (r.ai_category && r.ai_category !== 'unsure' && r.ai_confidence !== 'low') return r.ai_category
  return null
}

/** Needs a person: the AI was unsure, or not sure enough, and nobody has picked. */
export function needsCategoryReview(r: CategoryRecord | undefined): boolean {
  return !!r && !r.final_category && !!r.ai_at && effectiveCategory(r) === null
}
