// lib/passport-ocr.ts — read a passport / Thai ID photo with Claude and return
// the fields needed to auto-fill the guest check-in form.
//
// Env-gated: if ANTHROPIC_API_KEY is not set the feature stays dormant (returns
// { ok:false, disabled:true }) so the check-in flow keeps working unchanged.
// It NEVER throws — any failure resolves to a soft error the caller ignores,
// and the guest simply types the fields in by hand.
//
// Haiku: this is transcription, not judgement. The document says what it says,
// and the reasoning that is needed — reading an MRZ, turning "15 MAR 1990" into
// a date — is short, so low effort with thinking left on covers it at a
// fraction of the cost of a larger model. If Thai ID cards or Malaysian border
// passes come back wrong, ANTHROPIC_OCR_MODEL moves it up a tier without a
// code change.
import { claude, claudeEnabled, textOf, describeError, imageMediaType } from '@/lib/anthropic'

export type DocumentType = 'passport' | 'border_pass' | 'id_card' | 'other'

// A dependent (usually a child) listed on the SAME document, e.g. children on a
// parent's Malaysian Border Pass. Captured so the form can offer to add them.
export interface DependentPerson {
  full_name: string | null
  document_number: string | null // the child's IC / birth-cert (BC) no. as printed
  gender: 'M' | 'F' | null
  date_of_birth: string | null   // YYYY-MM-DD
}

export interface PassportFields {
  full_name: string | null       // as printed (latin / roman letters)
  document_number: string | null // passport No. / Border Pass No. / Thai ID (13 digits)
  nationality: string | null     // country/nationality as printed — resolved to ICAO code client-side
  gender: 'M' | 'F' | null
  date_of_birth: string | null   // normalised to YYYY-MM-DD
  document_type: DocumentType | null // passport / border_pass / national ID — used to enforce document rules for foreigners
  dependents: DependentPerson[]  // people listed on the same doc (children on a Border Pass); [] if none
}

export type OcrResult =
  | { ok: true; fields: PassportFields }
  | { ok: false; disabled?: boolean; error: string }

export function ocrEnabled(): boolean {
  return claudeEnabled()
}

const MODEL = process.env.ANTHROPIC_OCR_MODEL || 'claude-haiku-5-5'

// The shape of the answer, enforced server-side — the model cannot return a
// field this does not describe, so "Output JSON only, no prose, no code
// fences" stops being a request and becomes a guarantee.
//
// gender and document_type are typed only as string-or-null here, not as
// enums: normalise() below already rejects anything outside the allowed set,
// and keeping the vocabulary in one place beats having it in two that can
// disagree.
// Nullable is spelled anyOf, not type: ['string','null'] — a union written
// the second way is not in the supported list, and an unsupported schema is a
// 400 on every request rather than a bad field on one.
const nullableString = (description?: string) => ({
  anyOf: [{ type: 'string' }, { type: 'null' }],
  ...(description ? { description } : {}),
})

const PERSON_FIELDS = {
  full_name: nullableString(),
  document_number: nullableString(),
  gender: nullableString('M or F'),
  date_of_birth: nullableString('YYYY-MM-DD'),
} as const

const PASSPORT_SCHEMA = {
  type: 'object',
  properties: {
    ...PERSON_FIELDS,
    nationality: nullableString(),
    document_type: nullableString('passport | border_pass | id_card | other'),
    dependents: {
      type: 'array',
      items: {
        type: 'object',
        properties: { ...PERSON_FIELDS },
        required: ['full_name', 'document_number', 'gender', 'date_of_birth'],
        additionalProperties: false,
      },
    },
  },
  required: ['full_name', 'document_number', 'nationality', 'gender', 'date_of_birth', 'document_type', 'dependents'],
  additionalProperties: false,
} as const

const SYSTEM_PROMPT = `You are a passport / border-pass / national-ID reader for a hotel check-in form.
Extract ONLY what is clearly printed on the document in the image.

Fields:
- full_name: primary holder's full name in roman/latin letters, given + family, as printed on the machine-readable / english line
- document_number: passport number, OR Malaysian Border Pass "Pas No.", OR Thai national ID (13 digits, no spaces/dashes)
- nationality: country or nationality exactly as printed, e.g. "THAILAND", "United Kingdom", "CHINA"; for a Thai ID card use "Thailand"; for a Malaysian Border Pass use "Malaysia"
- gender: "M" or "F" — map male/ชาย/"L" (Lelaki) -> "M", female/หญิง/"P" (Perempuan) -> "F"
- date_of_birth: ISO date YYYY-MM-DD; convert any format (e.g. 15 MAR 1990, 15/03/1990) to this
- document_type: "passport" | "border_pass" | "id_card" | "other" — see rules
- dependents: other people (usually children) listed on the SAME document; [] if none

Rules:
- If a field is not readable or not present, use null. Never guess.
- document_type: decide primarily from the MRZ (machine-readable zone, the 2-line block of "<" characters at the bottom) when present — its FIRST character is the document code: "P" = passport (document_type = "passport"), "I"/"C" = national ID card. If there is no MRZ, use the document's header/title: "PASSPORT" header or a passport booklet layout = "passport"; "PAS SEMPADAN" / "BORDER PASS" / Malaysian flag with "Pas Sempadan" = "border_pass"; a national ID card (e.g. Thai บัตรประชาชน, Malaysian MyKad, driving licence) = "id_card"; "other" if unclear. Do not leave it null unless the image is unreadable.
- IMPORTANT: a Malaysian passport bio page ALSO prints the holder's national IC number under the label "No. Pengenalan / Identity No." — this is normal for a passport and must NOT cause you to classify it as "id_card". If the MRZ starts with "P" or the page shows passport-only fields (Tarikh Dikeluarkan/Date of Issue, Tarikh Tamat/Date of Expiry, Pejabat Pengeluar/Issuing Office, a passport number field), it is document_type = "passport" regardless of the Identity No. field being present.
- A Malaysian Border Pass may list children on a separate page. When the image shows additional people (each with their own Nama/Name + Tarikh Lahir/Date of Birth + IC/BC No.), return each one in "dependents". For a page that ONLY shows dependents (no primary holder block), put them all in "dependents" and set full_name/document_number to null. A dependent's document_number is their "No. KP / No. SB / IC No. / BC No." exactly as printed (keep the dashes).
- If there are no other people on the document, return "dependents": [].
- Prefer the English / machine-readable-zone (MRZ) spelling for names.`

// Read the given image bytes. `mime` like 'image/jpeg'. Returns extracted fields.
export async function ocrPassportImage(bytes: ArrayBuffer, mime: string): Promise<OcrResult> {
  const client = claude()
  if (!client) return { ok: false, disabled: true, error: 'ocr disabled' }

  try {
    const message = await client.messages.create({
      model: MODEL,
      // Room for the answer AND the thinking that precedes it, which is billed
      // as output: the old 400-token ceiling would have cut the reply off
      // mid-document. The answer itself is a few hundred tokens.
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      output_config: {
        // Transcription, not analysis — enough thinking to read an MRZ and
        // normalise a date, and no more.
        effort: 'low',
        format: { type: 'json_schema', schema: PASSPORT_SCHEMA },
      },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: imageMediaType(mime), data: Buffer.from(bytes).toString('base64') } },
          { type: 'text', text: 'Read this ID / passport and return the fields.' },
        ],
      }],
      // A guest is watching a spinner. Fail honestly rather than hang.
    }, { timeout: 45_000 })

    // A refusal arrives as a 200 with no answer in it — guard before reading.
    if (message.stop_reason === 'refusal') {
      return { ok: false, error: 'โมเดลปฏิเสธการอ่านเอกสารนี้ กรุณากรอกข้อมูลเอง' }
    }

    const content = textOf(message)
    if (!content) return { ok: false, error: 'empty response' }

    let parsed: Record<string, unknown>
    try { parsed = JSON.parse(content) } catch { return { ok: false, error: 'bad json' } }

    return { ok: true, fields: normalise(parsed) }
  } catch (e) {
    return { ok: false, error: describeError(e) }
  }
}

function normalise(o: Record<string, unknown>): PassportFields {
  const str = (v: unknown) => {
    const s = (v == null ? '' : String(v)).trim()
    return s && s.toLowerCase() !== 'null' ? s : null
  }
  const g = str(o.gender)?.toUpperCase()
  const gender = g === 'M' || g === 'F' ? (g as 'M' | 'F') : null

  // Keep only YYYY-MM-DD; drop anything the model couldn't normalise.
  const dobRaw = str(o.date_of_birth)
  const date_of_birth = dobRaw && /^\d{4}-\d{2}-\d{2}$/.test(dobRaw) ? dobRaw : null

  const dt = str(o.document_type)?.toLowerCase()
  const document_type: DocumentType | null =
    dt === 'passport' || dt === 'border_pass' || dt === 'id_card' || dt === 'other' ? (dt as DocumentType) : null

  // Dependents (children on the same document) — normalise each, drop empty entries.
  const rawDeps = Array.isArray(o.dependents) ? o.dependents : []
  const dependents: DependentPerson[] = rawDeps
    .map((d) => {
      const dep = (d ?? {}) as Record<string, unknown>
      const dg = str(dep.gender)?.toUpperCase()
      const dob = str(dep.date_of_birth)
      return {
        full_name: str(dep.full_name),
        document_number: str(dep.document_number),
        gender: dg === 'M' || dg === 'F' ? (dg as 'M' | 'F') : null,
        date_of_birth: dob && /^\d{4}-\d{2}-\d{2}$/.test(dob) ? dob : null,
      }
    })
    .filter((d) => d.full_name || d.document_number)

  return {
    full_name: str(o.full_name),
    document_number: str(o.document_number),
    nationality: str(o.nationality),
    gender,
    date_of_birth,
    document_type,
    dependents,
  }
}
