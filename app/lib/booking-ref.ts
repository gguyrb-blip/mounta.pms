// Global reservation number — SANN00001, SANN00002, … (one running sequence
// across every channel). Uses the atomic `next_booking_counter('sann')` RPC.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/**
 * Our own reservation numbers are always SANN + 5 digits. An OTA's number is
 * not one, and pasting one into this field costs us the internal reference that
 * the folio, the check-in link and every guest email are keyed on — Trip.com
 * and Agoda even issue two different numbers per booking, so there is nothing
 * stable to fall back on. OTA numbers belong in ota_reservation_number.
 */
export const SANN_REF = /^SANN\d{5}$/
export const isSannRef = (v: unknown) => SANN_REF.test(String(v ?? '').trim())

export async function nextSannRef(supabase: any): Promise<string> {
  try {
    const { data } = await supabase.rpc('next_booking_counter', { p_source: 'sann' })
    const n = typeof data === 'number' ? data : Number(data)
    if (Number.isFinite(n) && n > 0) return `SANN${String(n).padStart(5, '0')}`
  } catch { /* fall through to timestamp */ }
  return `SANN${Date.now().toString().slice(-5)}`
}
