// lib/tm30/export.ts — build the official TM30 import file (.xls) from guest data.
// Format mirrors the official template exactly: a single first sheet named
// "แบบแจ้งที่พัก Inform Accom", header row, then one data row per foreign guest.
import * as XLSX from 'xlsx'
export { resolveNationality } from './nationalities'

// Exact header row copied from the official template's import sheet.
export const TM30_HEADERS = [
  'ชื่อ\nFirst Name *',
  'ชื่อกลาง\nMiddle Name',
  'นามสกุล\nLast Name',
  'เพศ\nGender *',
  'เลขหนังสือเดินทาง\nPassport No. *',
  'สัญชาติ\nNationality *',
  'วัน เดือน ปี เกิด\nBirth Date\nDD/MM/YYYY(ค.ศ. / A.D.) \nเช่น 17/06/1985 หรือ 10/00/1985 หรือ 00/00/1985',
  'วันที่แจ้งออกจากที่พัก\nCheck-out Date\nDD/MM/YYYY(ค.ศ. / A.D.) \nเช่น 14/06/2023',
  'เบอร์โทรศัพท์\nPhone No.',
] as const

export const TM30_SHEET_NAME = 'แบบแจ้งที่พัก Inform Accom'

export interface Tm30Row {
  first_name: string
  middle_name?: string
  last_name?: string
  gender?: string        // 'M' | 'F' | ''
  passport_no: string
  nationality: string    // ICAO 3-letter code
  birth_date?: string    // DD/MM/YYYY
  checkout_date?: string // DD/MM/YYYY
  phone?: string
}

// Split a single "full name (as on passport)" into first / middle / last.
export function splitName(full: string): { first: string; middle: string; last: string } {
  const parts = (full || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { first: '', middle: '', last: '' }
  if (parts.length === 1) return { first: parts[0], middle: '', last: '' }
  if (parts.length === 2) return { first: parts[0], middle: '', last: parts[1] }
  return { first: parts[0], last: parts[parts.length - 1], middle: parts.slice(1, -1).join(' ') }
}

// ISO date (YYYY-MM-DD…) → DD/MM/YYYY (A.D.). '' when unparseable.
export function fmtDMY(d?: string | null): string {
  if (!d) return ''
  const m = String(d).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

export function normGender(g?: string | null): string {
  const s = String(g ?? '').trim()
  const u = s.toUpperCase()
  if (u === 'M' || u === 'MALE' || s === 'ชาย') return 'M'
  if (u === 'F' || u === 'FEMALE' || s === 'หญิง') return 'F'
  return ''
}

// Build the .xls (BIFF8) workbook buffer that TM30 accepts.
export function buildTm30Xls(rows: Tm30Row[]): Buffer {
  const aoa: (string | null)[][] = [TM30_HEADERS as unknown as string[]]
  for (const r of rows) {
    aoa.push([
      r.first_name || '',
      r.middle_name || '',
      r.last_name || '',
      r.gender || '',
      r.passport_no || '',
      r.nationality || '',
      r.birth_date || '',
      r.checkout_date || '',
      r.phone || '',
    ])
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, TM30_SHEET_NAME)
  return XLSX.write(wb, { bookType: 'biff8', type: 'buffer' }) as Buffer
}
