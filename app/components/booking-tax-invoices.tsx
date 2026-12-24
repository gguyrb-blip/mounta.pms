'use client'
// The booking page's tax invoice card: this booking's tax invoices and credit
// notes, and the issue form opened right here, filled from the folio.
// Renders nothing for staff without the Tax invoices permission.
import React, { useCallback, useEffect, useState } from 'react'
import { type Config, type Doc, CreditForm, IssueForm, btn, money, primary, r2, thDate } from '@/components/tax-invoice-forms'

/** Fired by the booking page's action sheet to open the issue form. */
export const OPEN_TAX_INVOICE = 'mt:open-tax-invoice'

export function BookingTaxInvoices({ bookingId, wrap }: {
  bookingId: string
  wrap: (content: React.ReactNode) => React.ReactNode
}) {
  const [config, setConfig] = useState<Config | null>(null)
  const [docs, setDocs] = useState<Doc[]>([])
  const [allowed, setAllowed] = useState(true)
  const [issuing, setIssuing] = useState(false)
  const [crediting, setCrediting] = useState<Doc | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/tax-invoices?booking=${bookingId}`)
    if (r.status === 401 || r.status === 403) { setAllowed(false); return }
    const d = await r.json().catch(() => null)
    if (d?.docs) { setDocs(d.docs); setConfig(d.config) }
  }, [bookingId])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const open = () => { setIssuing(true); document.getElementById('tax-invoices')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }
    window.addEventListener(OPEN_TAX_INVOICE, open)
    return () => window.removeEventListener(OPEN_TAX_INVOICE, open)
  }, [])

  if (!allowed || !config) return null
  const content = (
    <div id="tax-invoices" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {!config.enabled && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.6 }}>{config.blocker}</div>}
      {docs.length === 0 && config.enabled && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>ยังไม่ได้ออกใบกำกับภาษีให้การจองนี้</div>}
      {docs.map(d => {
        const cn = d.kind === 'credit_note'
        const left = r2(d.total - d.credited)
        return (
          <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '9px 11px', background: 'var(--mt-bg-2)', borderRadius: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)', fontWeight: 600 }}>{d.doc_no}</div>
              <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)' }}>
                {thDate(d.issue_date)} · {d.buyer_name}
                {cn ? ` · ใบลดหนี้ของ ${d.ref_doc_no}` : d.credited > 0 ? (left <= 0.004 ? ' · ยกเลิกแล้ว' : ` · ลดหนี้ ฿${money(d.credited)}`) : ''}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)' }}>{cn ? '−' : ''}{money(d.total)}</span>
              <a style={{ ...btn, padding: '4px 10px', fontSize: 'var(--fs-caption)' }} href={`/api/admin/tax-invoices/${d.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
              {!cn && left > 0.004 && config.enabled && <button style={{ ...btn, padding: '4px 10px', fontSize: 'var(--fs-caption)' }} onClick={() => setCrediting(d)}>ลดหนี้</button>}
            </div>
          </div>
        )
      })}
      {note && <div role="status" style={{ fontSize: 'var(--fs-caption)', color: '#2E7D4F' }}>{note}</div>}
      {config.enabled && <button style={{ ...primary, justifyContent: 'center', marginTop: 4 }} onClick={() => setIssuing(true)}>🧾 ออกใบกำกับภาษี</button>}
      <a href="/admin/tax-invoices" style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textAlign: 'center' }}>ดูใบกำกับภาษีทั้งหมด →</a>
      {issuing && config.enabled && <IssueForm config={config} bookingId={bookingId} onClose={() => setIssuing(false)}
        onDone={no => { setIssuing(false); setNote(`ออกใบกำกับภาษี ${no} แล้ว`); load() }} />}
      {crediting && <CreditForm doc={crediting} onClose={() => setCrediting(null)}
        onDone={no => { setCrediting(null); setNote(`ออกใบลดหนี้ ${no} แล้ว`); load() }} />}
    </div>
  )
  return <>{wrap(content)}</>
}
