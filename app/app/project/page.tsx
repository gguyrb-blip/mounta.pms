// /project — SANN Project Management: the pre-company expense register,
// checked. Same staff login as /admin, its own link, needs Accounting.
//
// Reads the Google Sheet on every load and re-runs lib/project-expenses/rules,
// so fixing a row in the sheet and refreshing is the whole loop. Nothing here
// writes to the sheet.
import Link from 'next/link'
import { getCurrentStaff } from '@/lib/auth'
import { can } from '@/lib/permissions'
import { loadChecked, sheetUrl } from '@/lib/project-expenses/load'
import ProjectDashboard from './ProjectDashboard'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'SANN Project Management' }

export default async function ProjectPage() {
  const staff = await getCurrentStaff()
  if (!can(staff, 'accounting')) {
    return (
      <main style={{ maxWidth: 520, margin: '15vh auto', padding: 'var(--sp-5)', textAlign: 'center', color: 'var(--sann-ink)' }}>
        <h1 style={{ fontSize: 'var(--fs-title)', fontWeight: 600, margin: 0 }}>ไม่มีสิทธิ์เข้าหน้านี้</h1>
        <p style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)' }}>
          หน้านี้ต้องมีสิทธิ์ Accounting — ขอให้เจ้าของเปิดสิทธิ์ให้ที่หน้า Staff
        </p>
        <Link href="/login?next=/project" style={{ color: 'var(--sann-terracotta)', fontSize: 'var(--fs-body)' }}>เข้าสู่ระบบด้วยบัญชีอื่น</Link>
      </main>
    )
  }

  let data: Awaited<ReturnType<typeof loadChecked>> | null = null
  let error: string | null = null
  try { data = await loadChecked() } catch (e) { error = (e as Error).message }

  return (
    <ProjectDashboard
      data={data}
      error={error}
      sheetUrl={sheetUrl()}
      staffName={staff?.full_name || staff?.email || ''}
      billPreview={!!(process.env.PROJECT_BILL_URL && process.env.PROJECT_BILL_TOKEN)}
    />
  )
}
