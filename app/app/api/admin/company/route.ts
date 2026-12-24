// /api/admin/company — the company that issues tax invoices (Settings › บริษัท).
//   GET → { migrated, company, env, blocker }
//   PUT { name_th, name_en, address_th, tax_id, branch } → { company, blocker }
//
// One row (company_settings.id = 1). An empty field falls back to its env var,
// so a deployment that already set COMPANY_TAX_ID keeps working unchanged.
// Documents already issued keep the seller they were issued with.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { envSeller, loadSeller, taxInvoiceBlocker, validTaxId } from '@/lib/tax-invoice'

export const dynamic = 'force-dynamic'

const FIELDS = ['name_th', 'name_en', 'address_th', 'tax_id', 'branch'] as const
const MAX: Record<(typeof FIELDS)[number], number> = { name_th: 200, name_en: 200, address_th: 500, tax_id: 13, branch: 60 }

export async function GET() {
  const guard = await requirePermission('settings'); if (guard) return guard
  const supabase = await createClient()
  const { data, error } = await supabase.from('company_settings').select('*').eq('id', 1).maybeSingle()
  // 42P01: the table is not there yet — the migration has not been run.
  const migrated = !(error && (error.code === '42P01' || /does not exist|schema cache/i.test(error.message)))
  const seller = await loadSeller(supabase)
  return NextResponse.json({ migrated, company: data ?? null, env: envSeller(), blocker: taxInvoiceBlocker(seller) })
}

export async function PUT(req: NextRequest) {
  const guard = await requirePermission('settings'); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const row: Record<string, string | null> = {}
  for (const k of FIELDS) {
    let v = String(body[k] ?? '').trim()
    if (k === 'tax_id') v = v.replace(/\D/g, '')
    if (v.length > MAX[k]) return NextResponse.json({ error: `ข้อความยาวเกินไป (${k})` }, { status: 400 })
    row[k] = v || null
  }
  if (row.tax_id && !validTaxId(row.tax_id)) {
    return NextResponse.json({ error: 'เลขประจำตัวผู้เสียภาษีไม่ถูกต้อง ต้องเป็นตัวเลข 13 หลักและเลขตัวสุดท้ายตรงตามสูตรของกรมสรรพากร' }, { status: 400 })
  }
  const me = await getCurrentStaff()
  const supabase = await createClient()
  const { data, error } = await supabase.from('company_settings')
    .upsert({ id: 1, ...row, updated_at: new Date().toISOString(), updated_by: me?.full_name ?? me?.email ?? null })
    .select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  await audit('company.update', { type: 'company_settings', id: '1' }, { tax_id: row.tax_id, branch: row.branch })
  return NextResponse.json({ company: data, blocker: taxInvoiceBlocker(await loadSeller(supabase)) })
}
