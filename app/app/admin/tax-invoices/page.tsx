'use client'
// ใบกำกับภาษี — issue tax invoices from a booking's folio, correct them with
// credit notes, and download the month's sales-tax report for the VAT return.
//
// Issued documents are final (the database refuses edits), so the issue form
// shows the finished figures and asks once before taking a number.
import React, { Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { AdminTopbar } from '../admin-shell'

import {
  type Config, type Doc, CreditForm, IssueForm, btn, card, inp, lbl, money, primary, r2, td, th, thDate, thisMonth,
} from '@/components/tax-invoice-forms'

export default function TaxInvoicesPage() {
  return <Suspense fallback={null}><TaxInvoicesBody /></Suspense>
}

function TaxInvoicesBody() {
  const params = useSearchParams()
  const [month, setMonth] = useState(thisMonth())
  const [docs, setDocs] = useState<Doc[]>([])
  const [summary, setSummary] = useState({ invoices: 0, credit_notes: 0, subtotal: 0, vat: 0, total: 0 })
  const [config, setConfig] = useState<Config | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [issuing, setIssuing] = useState<string | null>(params.get('booking') ? params.get('booking') : null)
  const [crediting, setCrediting] = useState<Doc | null>(null)
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 3500) }

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const r = await fetch(`/api/admin/tax-invoices?month=${month}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'โหลดข้อมูลไม่สำเร็จ')
      setDocs(d.docs); setSummary(d.summary); setConfig(d.config)
    } catch (e) { setError(e instanceof Error ? e.message : 'error') } finally { setLoading(false) }
  }, [month])
  useEffect(() => { load() }, [load])

  return (
    <>
      <AdminTopbar breadcrumb={{ current: 'ใบกำกับภาษี' }} title="ใบกำกับภาษี"
        right={config?.enabled ? <button style={primary} onClick={() => setIssuing('')}>+ ออกใบกำกับภาษี</button> : undefined} />
      <div style={{ padding: 20, maxWidth: 1280, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {config && !config.enabled && (
          <div style={{ ...card, background: '#FFF7E8', borderColor: '#F2D9A6', color: '#7A4B00', lineHeight: 1.7 }}>
            <b>ยังออกใบกำกับภาษีไม่ได้</b><br />{config.blocker}<br />
            <span style={{ fontSize: 'var(--fs-caption)' }}>
              ตั้งค่าใน Vercel → Environment Variables: <code>COMPANY_TAX_ID</code> (13 หลัก), <code>COMPANY_BRANCH</code> (เช่น สำนักงานใหญ่ หรือ 00001),{' '}
              <code>NEXT_PUBLIC_COMPANY_NAME_TH</code> และ <code>NEXT_PUBLIC_COMPANY_ADDRESS_TH</code> แล้ว deploy ใหม่
            </span>
          </div>
        )}
        {config?.enabled && (
          <div style={{ ...card, display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center', fontSize: 'var(--fs-small)' }}>
            <div style={{ flex: '1 1 320px' }}>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600, marginBottom: 2 }}>ผู้ออกเอกสาร</div>
              <b>{config.seller.name}</b> · เลขประจำตัวผู้เสียภาษี {config.seller.tax_id} · {config.seller.branch}
              <div style={{ color: 'var(--mt-muted)' }}>{config.seller.address}</div>
            </div>
            <div style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)', lineHeight: 1.6 }}>
              VAT {config.vat_rate}% · ราคา{config.prices_include_vat ? 'รวม' : 'ไม่รวม'} VAT<br />
              เลขที่รันต่อเนื่อง แก้ไขหรือลบไม่ได้ · แก้ไขด้วยใบลดหนี้
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label style={lbl}>เดือน
            <input type="month" value={month} onChange={e => setMonth(e.target.value)} style={{ ...inp, width: 180 }} />
          </label>
          <a style={btn} href={`/api/admin/tax-invoices?month=${month}&format=csv`}>⬇ รายงานภาษีขาย (CSV)</a>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          {[
            ['เอกสาร', `${summary.invoices} ใบกำกับ${summary.credit_notes ? ` · ${summary.credit_notes} ใบลดหนี้` : ''}`],
            ['มูลค่าก่อน VAT', `฿${money(summary.subtotal)}`],
            ['ภาษีขาย (VAT)', `฿${money(summary.vat)}`],
            ['รวมทั้งสิ้น', `฿${money(summary.total)}`],
          ].map(([k, v]) => (
            <div key={k} style={card}>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }}>{k}</div>
              <div style={{ fontSize: 22, fontWeight: 600, marginTop: 4 }}>{v}</div>
            </div>
          ))}
        </div>

        <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
          {error && <p style={{ padding: 20, color: '#B42335' }}>{error}</p>}
          {!error && !loading && docs.length === 0 && <p style={{ padding: 40, textAlign: 'center', color: 'var(--mt-muted)' }}>ยังไม่มีใบกำกับภาษีในเดือนนี้</p>}
          {loading && <p style={{ padding: 40, textAlign: 'center', color: 'var(--mt-muted)' }}>กำลังโหลด…</p>}
          {!loading && docs.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>เลขที่</th><th style={th}>วันที่</th><th style={th}>ลูกค้า</th><th style={th}>การจอง</th>
                <th style={{ ...th, textAlign: 'right' }}>มูลค่า</th><th style={{ ...th, textAlign: 'right' }}>VAT</th><th style={{ ...th, textAlign: 'right' }}>รวม</th>
                <th style={th}>สถานะ</th><th style={th}></th>
              </tr></thead>
              <tbody>
                {docs.map(d => {
                  const cn = d.kind === 'credit_note'
                  const left = r2(d.total - d.credited)
                  const status = cn ? <span style={{ color: '#8A5A12' }}>ใบลดหนี้ · อ้างถึง {d.ref_doc_no}</span>
                    : d.credited <= 0 ? <span style={{ color: '#2E7D4F' }}>ออกแล้ว</span>
                    : left <= 0.004 ? <span style={{ color: '#B42335' }}>ยกเลิกแล้ว (ลดหนี้ครบ)</span>
                    : <span style={{ color: '#8A5A12' }}>ลดหนี้แล้ว ฿{money(d.credited)}</span>
                  return (
                    <tr key={d.id}>
                      <td style={{ ...td, fontFamily: 'var(--ff-mono)', whiteSpace: 'nowrap' }}>{d.doc_no}</td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>{thDate(d.issue_date)}</td>
                      <td style={td}>{d.buyer_name}{d.buyer_tax_id && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{d.buyer_tax_id}</div>}</td>
                      <td style={td}>{d.booking_id ? <a href={`/admin/bookings/${d.booking_id}`} style={{ color: 'var(--mt-terracotta)', fontFamily: 'var(--ff-mono)' }}>{d.booking_ref}</a> : '—'}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{cn ? '−' : ''}{money(d.subtotal)}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{cn ? '−' : ''}{money(d.vat_amount)}</td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{cn ? '−' : ''}{money(d.total)}</td>
                      <td style={{ ...td, fontSize: 'var(--fs-caption)' }}>{status}</td>
                      <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                        <a style={{ ...btn, padding: '5px 12px' }} href={`/api/admin/tax-invoices/${d.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>{' '}
                        {!cn && left > 0.004 && config?.enabled && <button style={{ ...btn, padding: '5px 12px' }} onClick={() => setCrediting(d)}>ออกใบลดหนี้</button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {issuing !== null && config?.enabled && (
        <IssueForm config={config} bookingId={issuing} onClose={() => setIssuing(null)}
          onDone={(no) => { setIssuing(null); flash(`ออกใบกำกับภาษี ${no} แล้ว`); setMonth(thisMonth()); load() }} />
      )}
      {crediting && (
        <CreditForm doc={crediting} onClose={() => setCrediting(null)}
          onDone={(no) => { setCrediting(null); flash(`ออกใบลดหนี้ ${no} แล้ว`); load() }} />
      )}
      {toast && <div role="status" style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: 'var(--mt-ink)', color: '#fff', padding: '10px 18px', borderRadius: 999, fontSize: 'var(--fs-small)', zIndex: 60 }}>{toast}</div>}
    </>
  )
}

