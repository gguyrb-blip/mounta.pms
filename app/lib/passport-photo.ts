// lib/passport-photo — one guest slot holds one photo.
//
// THE LEAK THIS CLOSES
//
// Every upload writes a fresh path, `<booking>/guest-<n>-<timestamp>.jpg`, and
// then points the registration at it. A guest who retakes the picture — and
// they do, because the first one is blurry, or the glare is wrong, or they
// framed the wrong page — gets a second file, and the first is never referenced
// again by anything. Nothing ever deleted it.
//
// 389 files, 72 MB, 37% of everything in the bucket, on an account whose whole
// storage allowance is 1 GB. One booking had thirteen. The guest register was
// paying for every discarded attempt anybody had ever made.
//
// WHY THE PREFIX, NOT THE STORED PATH
//
// The obvious fix is "delete whatever the row pointed at before". That works
// for Thungsao, where the row exists by upload time, and not for Hat Yai, where
// the photo is uploaded first and the rows are written when the form is
// submitted at the end — there is nothing to read.
//
// The prefix is true in both: within one booking, `guest-3-*` is the third
// guest's slot, and a file there that is not the one just written is a
// superseded attempt. That also sweeps up the attempts made before this
// existed, the next time that guest's photo is touched.
//
// Never fatal. A photo that failed to delete costs storage; a check-in that
// failed because of a cleanup costs the guest their room.

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Remove earlier photos for this booking's guest slot, keeping `keepPath`.
 * Returns how many files went, for logging.
 */
export async function removeSupersededPhotos(
  supabase: any,
  bookingId: string,
  guestIndex: number,
  keepPath: string,
): Promise<number> {
  try {
    const { data, error } = await supabase.storage.from('passports').list(bookingId, { limit: 100 })
    if (error || !data?.length) return 0

    const slot = `guest-${guestIndex}-`
    const stale = (data as { name: string }[])
      .map(f => `${bookingId}/${f.name}`)
      .filter(p => p !== keepPath && p.startsWith(`${bookingId}/${slot}`))

    if (!stale.length) return 0
    const { error: rmErr } = await supabase.storage.from('passports').remove(stale)
    if (rmErr) { console.error('[passport-photo] cleanup failed (non-fatal)', rmErr.message); return 0 }
    return stale.length
  } catch (e) {
    console.error('[passport-photo] cleanup failed (non-fatal)', e)
    return 0
  }
}
