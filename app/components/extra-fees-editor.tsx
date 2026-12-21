'use client'
import React from 'react'

export type ExtraFee = { type: string; amount: number; note?: string }

// Fee categories (the dropdown). `adr: true` = counts as accommodation revenue
// (feeds ADR / RevPAR); the rest are ancillary revenue.
export const FEE_TYPES: { key: string; label: string; adr?: boolean }[] = [
  { key: 'extra_bed', label: 'Extra Bed', adr: true },
  { key: 'extra_person', label: 'Extra Person', adr: true },
  { key: 'early_checkin', label: 'Early check-in' },
  { key: 'late_checkout', label: 'Late check-out' },
  { key: 'cleaning', label: 'Cleaning fee' },
  { key: 'reserved_parking', label: 'Reserved Parking Fee' },
  { key: 'damage', label: 'Damage Charge' },
  { key: 'misc', label: 'Miscellaneous' },
]
export const FEE_LABEL: Record<string, string> = Object.fromEntries(FEE_TYPES.map(t => [t.key, t.label]))
export const ADR_FEE_TYPES = new Set(FEE_TYPES.filter(t => t.adr).map(t => t.key))

// Backward-compat: old fees were { label, amount }. Map a label → a type.
export function normalizeFee(f: unknown): ExtraFee {
  const o = (f ?? {}) as { type?: string; label?: string; amount?: number | string; note?: string }
  if (typeof o.type === 'string' && o.type) return { type: o.type, amount: Number(o.amount) || 0, note: o.note || '' }
  const label = String(o.label ?? '')
  const l = label.toLowerCase()
  const type =
    l.includes('clean') ? 'cleaning' :
    l.includes('bed') ? 'extra_bed' :
    (l.includes('person') || l.includes('guest') || l.includes('pax')) ? 'extra_person' :
    (l.includes('park')) ? 'reserved_parking' :
    (l.includes('early')) ? 'early_checkin' :
    (l.includes('late')) ? 'late_checkout' :
    (l.includes('damage')) ? 'damage' : 'misc'
  return { type, amount: Number(o.amount) || 0, note: (label && label !== 'Other' && !FEE_LABEL[type]) ? label : '' }
}

export function ExtraFeesEditor({
  fees, onChange,
}: {
  fees: ExtraFee[]
  onChange: (fees: ExtraFee[]) => void
}) {
  function updateFee(idx: number, patch: Partial<ExtraFee>) {
    onChange(fees.map((f, i) => i === idx ? { ...f, ...patch } : f))
  }
  function removeFee(idx: number) { onChange(fees.filter((_, i) => i !== idx)) }
  function addFee() { onChange([...fees, { type: 'misc', amount: 0, note: '' }]) }

  const total = fees.reduce((s, f) => s + (Number(f.amount) || 0), 0)
  const inp: React.CSSProperties = { padding: '6px 8px', border: '1px solid var(--sann-line)', borderRadius: 6, fontSize: 'var(--fs-small)', background: 'var(--sann-bg)' }

  return (
    <div style={{ border: '1px solid var(--sann-line)', borderRadius: 10, overflow: 'hidden', background: 'var(--sann-bg-2)' }}>
      <div style={{ padding: '10px 14px', background: 'var(--sann-card)', borderBottom: fees.length > 0 ? '1px solid var(--sann-line)' : 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em' }}>Extra fees</span>
        <button type="button" onClick={addFee} style={{ padding: '4px 10px', fontSize: 'var(--fs-caption)', fontWeight: 600, background: 'none', border: '1px solid var(--sann-line)', borderRadius: 6, cursor: 'pointer', color: 'var(--sann-ink)' }}>+ Add fee</button>
      </div>

      {fees.length === 0 ? (
        <div style={{ padding: '12px 14px', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center' }}>ยังไม่มีค่าธรรมเนียมเพิ่ม — กด + Add fee</div>
      ) : (
        <>
          {fees.map((fee, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '150px 110px 1fr 30px', gap: 8, padding: '8px 14px', alignItems: 'center', borderBottom: i < fees.length - 1 ? '1px solid var(--sann-line)' : 'none' }}>
              <select value={fee.type} onChange={e => updateFee(i, { type: e.target.value })} style={inp}>
                {FEE_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
              <input type="number" value={fee.amount} onChange={e => updateFee(i, { amount: Number(e.target.value) || 0 })} placeholder="0" style={{ ...inp, fontFamily: 'var(--ff-mono)', textAlign: 'right' }} />
              <input type="text" value={fee.note ?? ''} onChange={e => updateFee(i, { note: e.target.value })} placeholder="หมายเหตุ (ถ้ามี)" style={inp} />
              <button type="button" onClick={() => removeFee(i)} title="Remove" style={{ width: 28, height: 28, borderRadius: 6, background: 'transparent', border: '1px solid var(--sann-line)', cursor: 'pointer', color: 'var(--sann-muted)', fontSize: 14, lineHeight: 1 }}>✕</button>
            </div>
          ))}
          <div style={{ padding: '10px 14px', background: 'var(--sann-card)', borderTop: '1px solid var(--sann-line)', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>Fees subtotal</span>
            <span style={{ fontSize: 'var(--fs-body)', fontWeight: 700, fontFamily: 'var(--ff-mono)' }}>฿{total.toLocaleString()}</span>
          </div>
        </>
      )}
    </div>
  )
}

// Default starter fees per source.
export function defaultExtraFees(source: string): ExtraFee[] {
  if (source === 'airbnb') return [{ type: 'cleaning', amount: 0, note: '' }]
  return []
}
