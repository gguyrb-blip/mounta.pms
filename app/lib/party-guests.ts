// lib/party-guests — one Guest information record per person in a party.
//
// Lifted out of /api/stay/sign (a route file may export nothing but its
// handlers) so the rule can be exercised on its own.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { sameNameDifferentShape, syncGuestFromIdCard } from '@/lib/guest-identity'

// ── Each bed's own occupant, onto that booking's own guest record ──
//
// A party of two arrives on one OTA reservation and becomes two bookings, one
// per bed. Their names and ID numbers are captured correctly, per bed, in
// booking_guests — but the `guests` row each booking points at came from the
// OTA import and carries the LEAD's name on every booking in the party. So
// Admin showed bed 102 as the person sleeping in bed 101, with no ID number,
// and it read as if the ID details had never been split.
//
// The lead keeps their row, and the identity gate in lib/guest-identity
// decides what of their card may be copied onto it. Everyone else keeps their
// row only if it is demonstrably THEIRS — the same document number, or the
// same name written differently. Otherwise it is the lead's identity copied
// in by the OTA import (or someone else's entirely), and they get a row of
// their own. The old row is never rewritten: it may be a returning guest's
// profile, with past stays hanging off it.
//
// Without this, the gate met a second person whose record said the lead's
// name, answered "names differ — needs a human", and left it there.
//
// `bookings` is the party in the guest's order; `leadId` is the booking the
// details screen's person sleeps in. Best-effort: it never throws.
export async function splitPartyGuests(
  supabase: any,
  bookings: { id: string; guest_id: string | null }[],
  leadId: string,
): Promise<void> {
  try {
    const { data: regs } = await supabase.from('booking_guests')
      .select('booking_id, full_name, nationality, passport_number, date_of_birth, gender')
      .in('booking_id', bookings.map(b => b.id)).eq('guest_index', 1)
    const lead = bookings.find(b => b.id === leadId) ?? bookings[0]
    const contact = lead?.guest_id
      ? (await supabase.from('guests').select('phone, email').eq('id', lead.guest_id).maybeSingle()).data
      : null

    const idOf = (v?: string | null) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    for (const b of bookings) {
      const reg = ((regs ?? []) as any[]).find(r => r.booking_id === b.id)
      if (!reg?.full_name?.trim()) continue
      const fields: Record<string, string> = { full_name: reg.full_name.trim() }
      if (reg.nationality) fields.nationality = reg.nationality
      if (reg.passport_number) fields.passport_number = reg.passport_number
      // Everything the registration establishes, so the new row describes the
      // same person the card does rather than a thinner version of them.
      if (reg.date_of_birth) fields.date_of_birth = reg.date_of_birth
      if (reg.gender) fields.gender = reg.gender

      const sharesRow = b.guest_id && bookings.some(o => o.id !== b.id && o.guest_id === b.guest_id)
      if (b.id === lead?.id) {
        // Gated rather than blanket: the card can carry OCR debris, and
        // overwriting a readable record with it is worse than the mismatch.
        if (b.guest_id) await syncGuestFromIdCard(supabase, b.id)
        continue
      }
      let own = false
      if (b.guest_id && !sharesRow) {
        const { data: rec } = await supabase.from('guests')
          .select('full_name, passport_number').eq('id', b.guest_id).maybeSingle()
        const recId = idOf(rec?.passport_number), regId = idOf(reg.passport_number)
        own = !!rec && ((!!recId && recId === regId)
          || !!sameNameDifferentShape(reg.full_name, rec.full_name ?? '', reg.passport_number, rec.passport_number))
      }
      if (own) {
        await syncGuestFromIdCard(supabase, b.id)
      } else {
        // A row of their own, with the party's contact details carried across.
        const { data: made } = await supabase.from('guests')
          .insert({ ...fields, phone: contact?.phone ?? null, email: contact?.email ?? null })
          .select('id').single()
        if (made?.id) await supabase.from('bookings').update({ guest_id: made.id }).eq('id', b.id)
      }
    }
  } catch (e) {
    // Never fail a completed check-in over a naming tidy-up.
    console.error('[party-guests] per-booking guest sync failed (non-fatal)', e)
  }
}
