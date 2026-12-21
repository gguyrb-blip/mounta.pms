// lib/project-expenses/edit — which columns of tab 03 the /project page may
// change, shared by the form and the API. Client-safe.
//
// Must stay a subset of EDITABLE in docs/project-bill-proxy.gs: the script is
// the last line, this is the first. ID, Source File and the bot's own columns
// are deliberately not here — the bot and the bill previews depend on them.

export const EDITABLE_FIELDS = [
  'Document Date', 'Document No.', 'Vendor', 'Vendor Tax ID', 'Project',
  'Description', 'Taxable Amount', 'VAT', 'Document Total', 'Paid Amount', 'Paid By',
  'Payment Method', 'Document Status', 'Notes',
] as const
export type EditableField = typeof EDITABLE_FIELDS[number]

export const NUMERIC_FIELDS = ['Taxable Amount', 'VAT', 'Document Total', 'Paid Amount'] as const

/** The values the sheet's Project dropdown allows. */
export const PROJECTS = ['SANN Stay Hatyai', 'SANN Stay Thungsao - Hostel', 'Shared / Company', 'Company Registration']

/** Labels for the form, in the order it shows them. */
export const FIELD_LABEL: Record<EditableField, string> = {
  'Document Date': 'วันที่ในบิล',
  'Document No.': 'เลขที่เอกสาร',
  'Vendor': 'ผู้ขาย / ผู้รับเงิน',
  'Vendor Tax ID': 'เลขผู้เสียภาษีผู้ขาย',
  'Project': 'โครงการ',
  'Description': 'รายละเอียด',
  'Taxable Amount': 'ยอดก่อน VAT',
  'VAT': 'VAT',
  'Document Total': 'ยอดรวมในบิล',
  'Paid Amount': 'ยอดที่จ่ายจริง',
  'Paid By': 'ผู้จ่าย',
  'Payment Method': 'วิธีชำระ',
  'Document Status': 'สถานะเอกสาร',
  'Notes': 'หมายเหตุ',
}
