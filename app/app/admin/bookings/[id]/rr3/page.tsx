'use client'
// บัตรทะเบียนผู้พัก (ร.ร.3) — one card per guest, ready to print.
//
// The Hotel Act B.E. 2547 requires a licensed hotel to keep a registration
// card for every guest, signed by them, and to produce it when an officer
// asks. Everything on it has been collected at check-in for months — name,
// nationality, document number, date of birth, dates, unit, and the guest's
// own signature off the form. It has simply never been laid out in the shape
// an inspector recognises.
//
// Built for paper. The screen version exists so staff can check a card before
// printing it; the print stylesheet is what the file is really for, because
// what gets filed is the sheet, not the page.
//
// Address, occupation and where the guest came from or is going next appear on
// the traditional card and are collected nowhere in this system. They print as
// ruled lines rather than being dropped: a card missing rows an officer looks
// for is worse than one with two lines filled in by hand.
import React, { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'

interface Person {
  index: number
  full_name: string | null
  nationality: string | null
  document_number: string | null
  date_of_birth: string | null
  gender: string | null
  phone: string | null
  address: string | null
  occupation: string | null
  arriving_from: string | null
  going_to: string | null
}
interface Card {
  booking: {
    id: string; ref: string; ota_ref: string | null; source: string | null
    check_in: string; check_out: string; actual_check_in_at: string | null
    nights: number | null; guests: number; unit: string; status: string
  }
  property: { name: string; address: string; phone: string }
  people: Person[]
  signature: string | null
  signed_at: string | null
  signature_ref: string | null
  lead_name: string | null
}

const thDate = (iso: string | null) => iso
  ? new Date(iso.length > 10 ? iso : iso + 'T00:00:00+07:00')
      .toLocaleDateString('th-TH', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' })
  : '—'
const thTime = (iso: string | null) => iso
  ? new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) + ' น.'
  : '—'
const GENDER: Record<string, string> = { M: 'ชาย', F: 'หญิง' }

export default function Rr3Page() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [data, setData] = useState<Card | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    fetch(`/api/admin/bookings/${id}/rr3`)
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) { setError(d.error ?? 'เปิดบัตรทะเบียนไม่สำเร็จ'); return }
        setData(d)
      })
      .catch(() => setError('เชื่อมต่อไม่สำเร็จ'))
  }, [id])
  useEffect(() => { load() }, [load])

  if (error) return <Shell><p style={{ padding: 40, textAlign: 'center', color: 'var(--sann-muted)' }}>{error}</p></Shell>
  if (!data) return <Shell><p style={{ padding: 40, textAlign: 'center', color: 'var(--sann-muted)' }}>กำลังโหลด…</p></Shell>

  return (
    <Shell>
      {/* Screen only: the toolbar must not end up on the filed sheet. */}
      <div className="rr3-toolbar" style={{
        display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between',
        padding: '14px 16px', flexWrap: 'wrap',
      }}>
        <button onClick={() => router.push(`/admin/bookings/${id}`)} style={btn}>← กลับไปหน้าการจอง</button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => window.print()} style={{ ...btn, background: 'var(--sann-terracotta)', color: '#fff', border: 0 }}>
            🖨 พิมพ์ / บันทึกเป็น PDF
          </button>
        </div>
      </div>

      {!data.signature && (
        <div className="rr3-toolbar" style={{
          margin: '0 16px 12px', padding: '10px 13px', borderRadius: 10, fontSize: 'var(--fs-caption)', lineHeight: 1.6,
          background: '#FEF3F0', border: '1px solid #F5D5CB', color: '#8C3A28',
        }}>
          การจองนี้ไม่มีลายเซ็นในระบบ (เช็คอินหน้าเคาน์เตอร์ ไม่ได้กรอกฟอร์มออนไลน์) — บัตรจะพิมพ์ช่องลายเซ็นว่างไว้ให้ผู้เข้าพักเซ็นด้วยปากกา
        </div>
      )}

      {data.people.map(p => (
        <article key={p.index} className="rr3-card">
          <header style={{ textAlign: 'center', borderBottom: '2px solid #000', paddingBottom: 8, marginBottom: 12 }}>
            <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, letterSpacing: '.04em' }}>บัตรทะเบียนผู้พัก</div>
            <div style={{ fontSize: 'var(--fs-caption)', marginTop: 2 }}>(แบบ ร.ร.3) — ตามพระราชบัญญัติโรงแรม พ.ศ. 2547</div>
          </header>

          <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.7, marginBottom: 12 }}>
            <div><b>ชื่อสถานที่พัก:</b> {data.property.name}</div>
            <div><b>ที่ตั้ง:</b> {data.property.address || '—'} &nbsp;·&nbsp; <b>โทร:</b> {data.property.phone || '—'}</div>
          </div>

          <Row label="ชื่อ – นามสกุล ผู้เข้าพัก" value={p.full_name} big />
          <div className="rr3-two">
            <Row label="สัญชาติ" value={p.nationality} />
            <Row label="เพศ" value={p.gender ? GENDER[p.gender] ?? p.gender : null} />
          </div>
          <div className="rr3-two">
            <Row label="เลขบัตรประชาชน / หนังสือเดินทาง" value={p.document_number} mono />
            <Row label="วัน เดือน ปีเกิด" value={p.date_of_birth ? thDate(p.date_of_birth) : null} />
          </div>
          <Row label="ที่อยู่" value={p.address} />
          <div className="rr3-two">
            <Row label="อาชีพ" value={p.occupation} />
            <Row label="โทรศัพท์" value={p.phone} mono />
          </div>
          <div className="rr3-two">
            <Row label="เดินทางมาจาก" value={p.arriving_from} />
            <Row label="จะเดินทางต่อไปยัง" value={p.going_to} />
          </div>

          <div style={{ borderTop: '1px solid #999', margin: '12px 0 10px' }} />

          <div className="rr3-two">
            <Row label="ห้องพัก / เตียง" value={data.booking.unit} />
            <Row label="จำนวนผู้เข้าพัก" value={`${data.booking.guests} คน`} />
          </div>
          <div className="rr3-two">
            <Row label="วันที่เข้าพัก" value={thDate(data.booking.check_in)} />
            <Row label="วันที่ออก" value={thDate(data.booking.check_out)} />
          </div>
          <div className="rr3-two">
            <Row label="เวลาที่ลงทะเบียน" value={data.booking.actual_check_in_at ? thTime(data.booking.actual_check_in_at) : null} />
            <Row label="เลขที่การจอง" value={data.booking.ota_ref ? `${data.booking.ref} · ${data.booking.ota_ref}` : data.booking.ref} mono />
          </div>

          <div style={{ display: 'flex', gap: 24, marginTop: 18, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 'var(--fs-caption)', marginBottom: 2 }}>ลายมือชื่อผู้เข้าพัก</div>
              <div style={{ height: 62, borderBottom: '1px solid #000', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 2 }}>
                {/* Drawn on the check-in form and stored as a data URL. One
                    signature covers the booking, so it prints on the lead
                    guest's card only; the others sign by hand. */}
                {p.index === 1 && data.signature
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={data.signature} alt="ลายมือชื่อ" style={{ maxHeight: 58, maxWidth: '100%' }} />
                  : null}
              </div>
              <div style={{ fontSize: 'var(--fs-micro)', textAlign: 'center', marginTop: 3 }}>
                ( {p.full_name ?? '.....................................'} )
              </div>
              {/* A signature on paper with nothing beside it cannot be traced
                  back to anything. This says it was signed electronically,
                  when, and gives a hash of the stored image that anyone with
                  the record can recompute and compare. */}
              {p.index === 1 && data.signature && data.signature_ref && (
                <div style={{ fontSize: 'var(--fs-micro)', color: '#555', textAlign: 'center', marginTop: 3, lineHeight: 1.45 }}>
                  ลงลายมือชื่ออิเล็กทรอนิกส์ผ่านระบบเช็คอินออนไลน์
                  {data.signed_at ? ` เมื่อ ${thDate(data.signed_at)} ${thTime(data.signed_at)}` : ''}
                  <br />รหัสอ้างอิงลายเซ็น: {data.signature_ref}
                </div>
              )}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 'var(--fs-caption)', marginBottom: 2 }}>ลายมือชื่อผู้จัดการ / ผู้รับลงทะเบียน</div>
              <div style={{ height: 62, borderBottom: '1px solid #000' }} />
              <div style={{ fontSize: 'var(--fs-micro)', textAlign: 'center', marginTop: 3 }}>( ..................................... )</div>
            </div>
          </div>

          {data.people.length > 1 && (
            <div style={{ fontSize: 'var(--fs-micro)', textAlign: 'right', marginTop: 8, color: '#555' }}>
              ผู้เข้าพักคนที่ {p.index} จาก {data.people.length}
            </div>
          )}
        </article>
      ))}

      <style>{`
        .rr3-card {
          background: #fff; color: #000; border: 1px solid #999; border-radius: 4px;
          padding: 20px 22px; margin: 0 16px 16px; max-width: 560px;
          font-family: var(--ff-sans, system-ui);
        }
        .rr3-two { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; }
        @media (max-width: 640px) { .rr3-two { grid-template-columns: 1fr; } }
        @media print {
          /* The filed sheet carries the card and nothing else — no toolbar, no
             app chrome, and one guest per page so a party of seven becomes
             seven cards that can be filed separately.

             A5, because that is the size these cards are kept at: a box of
             registration cards, not a folder of A4. Everything is stepped down
             to suit a 148mm sheet rather than being scaled by the printer,
             which is what turns a ruled line into a grey smudge. */
          .rr3-toolbar, .admin-topbar, .admin-sidebar, nav, header.admin-header { display: none !important; }
          body { background: #fff !important; }
          .rr3-card {
            border: none; margin: 0; padding: 0; max-width: none;
            font-size: 11px;
            page-break-after: always; break-after: page;
          }
          .rr3-card:last-child { page-break-after: auto; break-after: auto; }
          /* Two columns at 124mm would leave neither side room to hold a
             passport number, so every field takes the full width on paper. */
          .rr3-two { grid-template-columns: 1fr; }
          @page { size: A5; margin: 11mm; }
        }
      `}</style>
    </Shell>
  )
}

function Row({ label, value, big, mono }: { label: string; value: string | null; big?: boolean; mono?: boolean }) {
  return (
    <div style={{ marginBottom: 9 }}>
      <div style={{ fontSize: 'var(--fs-micro)', color: '#555' }}>{label}</div>
      <div style={{
        borderBottom: '1px dotted #666', minHeight: big ? 26 : 22,
        fontSize: big ? 15 : 13, fontWeight: big ? 700 : 500,
        fontFamily: mono ? 'var(--ff-mono, monospace)' : 'inherit',
        paddingBottom: 2,
      }}>{value || ' '}</div>
    </div>
  )
}

const btn: React.CSSProperties = {
  background: '#fff', border: '1px solid var(--sann-line)', borderRadius: 8,
  padding: '7px 13px', fontSize: 'var(--fs-small)', cursor: 'pointer', fontFamily: 'inherit',
}

const Shell = ({ children }: { children: React.ReactNode }) => (
  <div style={{ minHeight: '100vh', background: 'var(--sann-bg)', paddingBottom: 40 }}>{children}</div>
)
