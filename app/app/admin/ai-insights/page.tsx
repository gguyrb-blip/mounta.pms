'use client'
import Link from 'next/link'
import React, { useCallback, useEffect, useState } from 'react'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { SparkIcon } from '@/components/kiosk/icons'
import { SannLoader } from '@/components/sann-loader'

interface Insight {
  title: string
  body: string
  action: string
  tone?: 'warn' | 'tip' | 'good'
  evidence?: string[]
}

interface StatsData {
  insights?: Insight[]
  revenue_mtd?: number
  revenue_lm?: number
  occupancy_pct?: number
  adr?: number
}

type AiState =
  | { ok: true; findings: Insight[]; model: string; generatedAt: string; cached?: boolean }
  | { ok: false; disabled?: boolean; error: string }

function fmtMoney(n: number) { return '฿ ' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) }
function fmtWhen(iso: string) {
  try {
    return new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  } catch { return '' }
}

const TONE_STYLE: Record<string, { bg: string; border: string; icon: string }> = {
  warn:  { bg: '#FFF7ED', border: '#F59E0B', icon: '⚠' },
  tip:   { bg: '#EFF6FF', border: '#3B82F6', icon: '💡' },
  good:  { bg: '#F0FDF4', border: '#22C55E', icon: '✅' },
  default: { bg: 'var(--sann-card)', border: 'var(--sann-line)', icon: '🔍' },
}

function Card({ ins }: { ins: Insight }) {
  const style = TONE_STYLE[ins.tone ?? 'default'] ?? TONE_STYLE.default
  return (
    <div style={{
      padding: '18px 20px', background: style.bg, border: `1px solid ${style.border}`,
      borderRadius: 12, display: 'flex', gap: 14, alignItems: 'flex-start',
    }}>
      <div style={{ fontSize: 'var(--fs-title)', flexShrink: 0 }}>{style.icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)', marginBottom: 4 }}>{ins.title}</div>
        <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>{ins.body}</div>
        {ins.action && (
          <div style={{ marginTop: 8, fontSize: 'var(--fs-caption)', fontWeight: 600 }}>→ {ins.action}</div>
        )}
        {/* The figures it leaned on. A finding you cannot check is a rumour. */}
        {!!ins.evidence?.length && (
          <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {ins.evidence.map((e, i) => (
              <span key={i} style={{
                fontSize: 'var(--fs-micro)', fontFamily: 'var(--ff-mono)',
                background: 'rgba(0,0,0,.05)', border: '1px solid var(--sann-line)',
                borderRadius: 6, padding: '2px 7px', color: 'var(--sann-ink)',
              }}>{e}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default function AIInsightsPage() {
  const { activeId } = useAdminProperty()
  const [data, setData] = useState<StatsData | null>(null)
  const [ai, setAi] = useState<AiState | null>(null)
  const [aiLoading, setAiLoading] = useState(true)

  useEffect(() => {
    if (!activeId) return
    fetch(`/api/admin/stats?property_id=${activeId}&range=30d`)
      .then(r => r.json()).then(setData).catch(() => {})
  }, [activeId])

  // The analysis covers the whole business, not the property tab — it reads
  // both properties together, which is where the comparisons come from.
  const runAi = useCallback((refresh = false) => {
    setAiLoading(true)
    fetch(`/api/admin/insights/ai${refresh ? '?refresh=1' : ''}`)
      .then(r => r.json())
      .then((d: AiState) => setAi(d))
      .catch(() => setAi({ ok: false, error: 'เรียกการวิเคราะห์ไม่สำเร็จ' }))
      .finally(() => setAiLoading(false))
  }, [])

  useEffect(() => { runAi(false) }, [runAi])

  // The old rule cards. Kept, but no longer dressed up as AI — they are three
  // if-statements and they are labelled as three if-statements.
  const rules: Insight[] = []
  if (data) {
    if ((data.revenue_mtd ?? 0) > (data.revenue_lm ?? 0)) {
      rules.push({ title: 'รายได้เดือนนี้นำหน้าเดือนก่อน', body: `${fmtMoney(data.revenue_mtd ?? 0)} เทียบกับ ${fmtMoney(data.revenue_lm ?? 0)}`, action: '', tone: 'good' })
    }
    if ((data.occupancy_pct ?? 0) < 50) {
      rules.push({ title: `อัตราเข้าพัก ${data.occupancy_pct ?? 0}%`, body: 'ต่ำกว่าครึ่ง — ช่วงนี้ยังมีห้องว่างเหลือมาก', action: '', tone: 'warn' })
    }
    if ((data.adr ?? 0) > 0) {
      rules.push({ title: `ADR ${fmtMoney(data.adr ?? 0)} ต่อคืน`, body: 'ค่าห้องเฉลี่ยต่อคืนที่ขายได้ในเดือนนี้', action: '', tone: 'tip' })
    }
    rules.push(...(data.insights ?? []))
  }

  return (
    <>
      <AdminTopbar title="AI Insights" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <SparkIcon size={20} style={{ color: 'var(--sann-terracotta)' }} />
            <div>
              <h1>AI insights</h1>
              <div className="sub">
                อ่านตัวเลขชุดเดียวกับ Business Review แล้วให้โมเดลวิเคราะห์ — ไม่ส่งข้อมูลส่วนตัวของผู้เข้าพักออกไป
              </div>
            </div>
          </div>
          <button
            onClick={() => runAi(true)} disabled={aiLoading}
            style={{
              fontSize: 'var(--fs-caption)', padding: '7px 14px', borderRadius: 8,
              border: '1px solid var(--sann-line)', background: 'var(--sann-card)',
              cursor: aiLoading ? 'default' : 'pointer', fontWeight: 600, opacity: aiLoading ? .5 : 1,
            }}>
            {aiLoading ? 'กำลังวิเคราะห์…' : '↻ วิเคราะห์ใหม่'}
          </button>
        </div>

        {aiLoading ? (
          <SannLoader label="กำลังอ่านตัวเลขและวิเคราะห์…" />
        ) : ai?.ok ? (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {ai.findings.map((f, i) => <Card key={i} ins={f} />)}
            </div>
            <div style={{ marginTop: 12, fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>
              {ai.model} · วิเคราะห์เมื่อ {fmtWhen(ai.generatedAt)}
              {ai.cached && ' · ผลที่เก็บไว้ กด “วิเคราะห์ใหม่” เพื่อคำนวณรอบใหม่'}
              {' · '}ตัวเลขทั้งหมดมาจากระบบ ไม่ได้ให้โมเดลคำนวณเอง
            </div>
          </>
        ) : (
          <div style={{
            padding: '18px 20px', borderRadius: 12,
            background: ai?.disabled ? 'var(--sann-card)' : '#FFF7ED',
            border: `1px solid ${ai?.disabled ? 'var(--sann-line)' : '#F59E0B'}`,
            fontSize: 'var(--fs-small)', lineHeight: 1.7,
          }}>
            <b>{ai?.disabled ? 'ยังไม่ได้เปิดใช้งาน' : 'วิเคราะห์ไม่สำเร็จ'}</b>
            <div style={{ color: 'var(--sann-muted)', marginTop: 4 }}>{ai?.error}</div>
            {ai?.disabled && (
              <div style={{ color: 'var(--sann-muted)', marginTop: 8 }}>
                ตั้งค่า <code>ANTHROPIC_API_KEY</code> ใน Vercel แล้ว redeploy —
                ตัวอ่านพาสปอร์ตตอนเช็คอินใช้คีย์เดียวกันนี้
              </div>
            )}
          </div>
        )}

        {/* Rule-based cards, under their real name. */}
        {rules.length > 0 && (
          <div style={{ marginTop: 28 }}>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600, marginBottom: 10 }}>
              ตัวเลขเดือนนี้ (กฎพื้นฐาน ไม่ใช่โมเดล)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {rules.map((ins, i) => <Card key={i} ins={ins} />)}
            </div>
          </div>
        )}

        <div style={{ marginTop: 28, padding: '16px 20px', background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 'var(--fs-small)', marginBottom: 6 }}>ตัวเลขเต็ม ๆ อยู่ที่ไหน</div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.7 }}>
            <Link href="/admin/insights/business-review" style={{ color: 'var(--sann-terracotta)' }}>Business review</Link>
            {' '}สำหรับห้องและเงินของทั้งสองที่พัก หรือ{' '}
            <Link href="/admin/reports" style={{ color: 'var(--sann-terracotta)' }}>Reports</Link>
            {' '}เพื่อออกรายงานรายเดือน
          </div>
        </div>
      </div>
    </>
  )
}
