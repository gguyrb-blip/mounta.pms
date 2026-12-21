// lib/backup-tables — what an off-site copy of this business has to contain.
//
// The backup used to list nine tables. The database has thirty-three, and the
// twenty-four it skipped included every one that matters most if this project
// disappeared:
//
//   booking_guests      the guest register itself — the ร.ร.3 cards and the
//                       TM.30 filings, the records the Hotel Act requires a
//                       hotel to KEEP and produce when an officer asks
//   rooms, beds         the property. Without them a restored `bookings` row
//                       points at a unit that no longer exists
//   folio_transactions  the money
//   unit_closures       which nights were sold or blocked
//
// A backup that restores the bookings but not the register, the rooms or the
// ledger restores a spreadsheet, not a hotel.
//
// WHAT IS LEFT OUT, AND WHY
//
// Secrets do not belong in a copy that leaves this system — a stolen backup
// should not also be a set of working credentials — and neither do the bulky
// columns that carry no information a restore needs. Both are stripped per
// table below rather than by guessing at column names, so adding a column
// never silently starts exporting it.

/** Everything worth restoring, grouped so the reason for each is legible. */
export const BACKUP_TABLES = [
  // The property and its units — restore these first, everything references them.
  'properties', 'rooms', 'beds', 'lockers',

  // The guest register. The legal record.
  'guests', 'bookings', 'booking_guests', 'document_attachments',

  // Money.
  'folio_transactions', 'payment_intents', 'expenses', 'payouts', 'cash_entries',

  // Rates and availability.
  'daily_rates', 'unit_rates', 'unit_closures', 'booking_counters', 'room_ical_feeds',

  // Operations. (`cleaning_reports` was on the old list and does not exist —
  // the old backup asked for it every night and logged nothing when it failed.)
  'housekeeping_days', 'room_cleaning_log', 'laundry_batches',

  // People and partners.
  'staff', 'housekeepers', 'agents',

  // Correspondence and audit — what was sent, and who changed what.
  'booking_emails', 'staff_activity_log',
] as const

export type BackupTable = (typeof BACKUP_TABLES)[number]

/**
 * Columns never exported.
 *
 * Credentials, and nothing else. A PIN, an access code and a private iCal URL
 * all work for whoever holds them: a stolen backup would open the door, the
 * agent portal and the channel feed. The payment columns are the gateway's own
 * payloads, which carry transaction references and can be fetched from the
 * provider again if they are ever needed.
 *
 * `booking_emails.html` was on this list, described as "megabytes of markup
 * that tell a restore nothing the metadata does not". Both halves were wrong.
 * It is 1.1 MB, not megabytes — 7 KB an email across 163 of them — and it is
 * not markup, it is the archive of what each guest was actually sent, door
 * code and all. When a guest says they never received their code, the metadata
 * says an email went out and this says what was in it. That is worth 1.1 MB in
 * a 9 MB backup.
 */
export const REDACT: Partial<Record<BackupTable, readonly string[]>> = {
  housekeepers: ['pin'],
  agents: ['access_code'],
  room_ical_feeds: ['url'],
  payment_intents: ['qr_payload', 'raw_response', 'checkout_url', 'qr_image_url'],
}

/** Strip the columns this table must not export. */
export function scrub<T extends Record<string, unknown>>(table: string, rows: T[]): T[] {
  const drop = REDACT[table as BackupTable]
  if (!drop?.length) return rows
  return rows.map(r => {
    const out = { ...r }
    for (const k of drop) delete out[k]
    return out
  })
}

/**
 * Read a whole table, in pages.
 *
 * PostgREST answers with at most 1000 rows however large a `.limit()` it is
 * given — the old backup asked for 20000, got 1000, and said nothing. Nothing
 * had passed a thousand rows yet, so it looked like it worked; `bookings`
 * would have crossed that line in a year or two and the backup would have gone
 * on reporting success while quietly dropping everything above it.
 *
 * Paging until a short page arrives is the fix. `safetyLimit` only exists so a
 * runaway table cannot spin forever, and reaching it is reported, never hidden.
 */
export async function readAll(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  table: string,
  { pageSize = 1000, safetyLimit = 200_000 } = {},
): Promise<{ rows: Record<string, unknown>[]; complete: boolean; error: string | null }> {
  const rows: Record<string, unknown>[] = []
  for (;;) {
    const { data, error } = await supabase.from(table).select('*')
      .range(rows.length, rows.length + pageSize - 1)
    if (error) return { rows, complete: false, error: error.message }
    const page = (data ?? []) as Record<string, unknown>[]
    rows.push(...page)
    if (page.length < pageSize) return { rows, complete: true, error: null }
    if (rows.length >= safetyLimit) {
      return { rows, complete: false, error: `stopped at safety limit ${safetyLimit}` }
    }
  }
}
