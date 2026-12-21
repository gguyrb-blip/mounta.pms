// Run: node scripts/test-project-rules.mts <path-to-03-Receipt-Register.csv>
// Prints what the /project page would flag, so a rule change can be judged
// against the real register before it ships.
import { readFileSync } from 'node:fs'
import { parseCsv, toExpense, checkAll, overlay, totals, type CheckedIssue } from '../lib/project-expenses/rules.ts'

const rows = parseCsv(readFileSync(process.argv[2], 'utf8')).filter(r => r['ID']).map(toExpense)
const found = checkAll(rows)
const checked = new Map<string, CheckedIssue[]>(rows.map(r => [r.id, overlay(r, found.get(r.id) ?? [], [])]))
const count: Record<string, number> = {}
for (const is of found.values()) for (const i of is) count[i.code] = (count[i.code] ?? 0) + 1
console.log(rows.length, 'rows', count)
for (const r of rows) for (const i of found.get(r.id)!) if (process.argv[3] ? i.code === process.argv[3] : i.code.startsWith('DUP') || i.code.startsWith('AMT') || i.code === 'PAYEE_SELF' || i.code === 'CAT')
  console.log(r.id.padEnd(5), i.code.padEnd(10), i.message)
console.log(JSON.stringify(totals(rows, checked), null, 1))
