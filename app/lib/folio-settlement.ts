// lib/folio-settlement — which folio settlement types are money in our bank.
//
// A folio settlement says the GUEST has settled. It does not say the money is
// ours yet: a City Ledger line is an OTA's promise, and a Beam line is a card
// payment waiting for the gateway's transfer. Both arrive later, as a payout.
//
// Shared because two very different places have to agree on it — the folio,
// which decides a booking's payment status, and the payout importer, which
// decides whether a bank line finishes a booking or only part-pays it.
export const DEFERRED_SETTLEMENT = new Set(['city_ledger', 'beam'])

/** Of these settlements, how much has actually reached the bank. */
export function bankedFromFolio(rows: { type?: string | null; amount?: unknown }[] | null | undefined): number {
  const n = (rows ?? [])
    .filter(r => !DEFERRED_SETTLEMENT.has(String(r.type)))
    .reduce((s, r) => s + (Number(r.amount) || 0), 0)
  return Math.round(n * 100) / 100
}
