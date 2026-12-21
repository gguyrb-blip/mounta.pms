// lib/bank-statement — read a KBank "K-DEPOSIT statement of saving account"
// export and reconcile it against what the system thinks the bank did.
//
// The statement is the only account of what actually happened. Everything in
// Cash Flow is our claim about it: a payout somebody pressed, an expense
// somebody keyed. Reconciling is the act of finding the claims with no
// transaction behind them and the transactions nobody claimed.
//
// Pure functions, no database: a real exported file can be replayed against
// this without writing anything.

export interface BankRow {
  /** 1-based line in the file, so a finding can be pointed at. */
  line: number
  date: string          // YYYY-MM-DD
  time: string | null
  kind: string          // รายการ — the bank's own word for it
  channel: string | null
  detail: string | null
  /** Positive = money in. Withdrawals are negative. */
  amount: number
  balance: number | null
}

export interface BankStatement {
  account: string | null
  accountNo: string | null
  periodFrom: string | null
  periodTo: string | null
  opening: number | null
  closing: number | null
  /** What the bank says its own totals are — used to prove the parse. */
  statedIn: number | null
  statedOut: number | null
  statedInCount: number | null
  statedOutCount: number | null
  rows: BankRow[]
}

/** "1,234.56" → 1234.56 · "" → null */
const money = (s: string | null | undefined): number | null => {
  const t = String(s ?? '').replace(/[",\s]/g, '')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/** "05-07-26" → "2026-07-05". Two-digit years are this century. */
function thaiShortDate(s: string): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{2})$/.exec(String(s ?? '').trim())
  if (!m) return null
  return `20${m[3]}-${m[2]}-${m[1]}`
}

/**
 * A CSV reader that understands quoted fields containing commas and newlines.
 *
 * The bank's own header does both — the account holder's address is one quoted
 * field spanning two lines — so splitting on commas or on \n loses the file.
 */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const s = String(text ?? '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

/**
 * Which columns hold what.
 *
 * Found by reading the header row rather than by position: the export pads
 * every line with empty columns and the count has changed between exports, so
 * a fixed index is a bug waiting for the bank to add a field.
 */
function columnMap(header: string[]): Record<string, number> {
  const idx: Record<string, number> = {}
  header.forEach((h, i) => {
    const t = h.replace(/\s+/g, '')
    if (/^วันที่$/.test(t)) idx.date ??= i
    else if (/เวลา/.test(t)) idx.time ??= i
    else if (/^รายการ$/.test(t)) idx.kind ??= i
    else if (/ถอนเงิน/.test(t)) idx.out ??= i
    else if (/ฝากเงิน/.test(t)) idx.in ??= i
    else if (/ยอดคงเหลือ/.test(t)) idx.balance ??= i
    else if (/ช่องทาง/.test(t)) idx.channel ??= i
    else if (/รายละเอียด/.test(t)) idx.detail ??= i
  })
  return idx
}

/** Value at `col`, or the next non-empty cell after it — the export leaves the
 *  amount one column right of its header on some lines. */
const near = (row: string[], col: number | undefined): string | undefined => {
  if (col == null) return undefined
  for (let i = col; i < Math.min(col + 2, row.length); i++) {
    if (String(row[i] ?? '').trim()) return row[i]
  }
  return undefined
}

export function parseBankStatement(text: string): BankStatement {
  const rows = parseCsvRows(text)
  const headerAt = rows.findIndex(r => r.some(c => /^\s*วันที่\s*$/.test(c)) && r.some(c => /ถอนเงิน/.test(c)))
  const idx = headerAt >= 0 ? columnMap(rows[headerAt]) : {}

  // Header metadata, read by label so the layout can move.
  const findAfter = (label: RegExp): string | null => {
    for (const r of rows.slice(0, Math.max(headerAt, 0))) {
      const at = r.findIndex(c => label.test(String(c ?? '')))
      if (at < 0) continue
      for (let i = at + 1; i < r.length; i++) if (String(r[i] ?? '').trim()) return String(r[i]).trim()
    }
    return null
  }
  const period = findAfter(/รอบระหว่างวันที่/) ?? ''
  const pm = /(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(period)

  const totalsRow = (label: RegExp) => {
    for (const r of rows.slice(0, Math.max(headerAt, 0))) {
      if (!r.some(c => label.test(String(c ?? '')))) continue
      const nums = r.map(money).filter((n): n is number => n != null)
      // "…, 65, รายการ, 134,277.98" — the count is the small integer, the total
      // the largest figure on the line.
      const count = nums.find(n => Number.isInteger(n) && n < 10_000) ?? null
      const total = nums.length ? Math.max(...nums) : null
      return { count, total }
    }
    return { count: null, total: null }
  }
  const outT = totalsRow(/รวมถอนเงิน/)
  const inT = totalsRow(/รวมฝากเงิน/)

  const out: BankRow[] = []
  let opening: number | null = null
  for (let i = headerAt + 1; i < rows.length; i++) {
    const r = rows[i]
    const date = thaiShortDate(String(r[idx.date ?? 1] ?? ''))
    if (!date) continue
    const kind = String(r[idx.kind ?? 3] ?? '').trim()
    // The opening line carries a balance and no movement.
    if (/ยอดยกมา/.test(kind)) { opening = money(near(r, idx.balance)); continue }
    const moneyIn = money(near(r, idx.in))
    const moneyOut = money(near(r, idx.out))
    if (moneyIn == null && moneyOut == null) continue
    out.push({
      line: i + 1,
      date,
      time: String(r[idx.time ?? 2] ?? '').trim() || null,
      kind,
      channel: String(r[idx.channel ?? 10] ?? '').trim() || null,
      detail: String(r[idx.detail ?? 12] ?? '').trim() || null,
      amount: moneyIn != null ? moneyIn : -(moneyOut ?? 0),
      balance: money(near(r, idx.balance)),
    })
  }

  return {
    account: (findAfter(/ชื่อบัญชี/) ?? '').split('\n')[0]?.trim() || null,
    accountNo: findAfter(/เลขที่บัญชีเงินฝาก/),
    periodFrom: pm ? `${pm[3]}-${pm[2]}-${pm[1]}` : null,
    periodTo: pm ? `${pm[6]}-${pm[5]}-${pm[4]}` : null,
    opening,
    closing: money(findAfter(/ยอดยกไป/)) ?? (() => {
      for (const r of rows.slice(0, Math.max(headerAt, 0)))
        if (r.some(c => /ยอดยกไป/.test(String(c ?? '')))) {
          const nums = r.map(money).filter((n): n is number => n != null)
          return nums.length ? nums[nums.length - 1] : null
        }
      return null
    })(),
    statedIn: inT.total,
    statedOut: outT.total,
    statedInCount: inT.count,
    statedOutCount: outT.count,
    rows: out.sort((a, b) => a.date.localeCompare(b.date) || a.line - b.line),
  }
}

/** Does the parse agree with the bank's own stated totals? */
export function verifyStatement(st: BankStatement) {
  const inSum = round2(st.rows.filter(r => r.amount > 0).reduce((s, r) => s + r.amount, 0))
  const outSum = round2(st.rows.filter(r => r.amount < 0).reduce((s, r) => s - r.amount, 0))
  const inCount = st.rows.filter(r => r.amount > 0).length
  const outCount = st.rows.filter(r => r.amount < 0).length
  const computedClosing = st.opening != null ? round2(st.opening + inSum - outSum) : null

  // Every row states the balance it left behind, so the file carries its own
  // proof: walk it, and a row that was dropped, doubled or misread breaks the
  // chain exactly where it went wrong. Stronger than a pair of totals, which
  // two compensating errors can satisfy — and it names the line.
  const chain: number[] = []
  let run = st.opening
  for (const r of st.rows) {
    if (run != null && r.balance != null && Math.abs(round2(run + r.amount) - r.balance) > 0.005) {
      chain.push(r.line)
    }
    run = r.balance ?? (run != null ? round2(run + r.amount) : null)
  }

  return {
    inSum, outSum, inCount, outCount, computedClosing,
    /** Lines where the printed balance disagrees with the movement. */
    chainBreaks: chain,
    chainOk: chain.length === 0,
    inOk: st.statedIn == null || Math.abs(inSum - st.statedIn) < 0.01,
    outOk: st.statedOut == null || Math.abs(outSum - st.statedOut) < 0.01,
    countOk: (st.statedInCount == null || st.statedInCount === inCount)
      && (st.statedOutCount == null || st.statedOutCount === outCount),
    closingOk: st.closing == null || computedClosing == null
      || Math.abs(computedClosing - st.closing) < 0.01,
  }
}

export const round2 = (n: number) => Math.round(n * 100) / 100

// ── Reconciliation ─────────────────────────────────────────────────────

/** One movement as the system believes it happened. */
export interface SystemMove {
  id: string
  date: string
  /** Positive = money in. */
  amount: number
  label: string
  kind: 'payout' | 'expense' | 'manual'
  bookingRefs?: string[]
}

export interface MatchPair {
  bank: BankRow
  /** One movement, or the several that together make up this bank line. */
  system: SystemMove[]
  /** Days between the two dates — 0 is exact, the rest is the bank's own lag. */
  dayGap: number
  /** True when it took more than one of ours to explain one of theirs. */
  grouped: boolean
}

export interface Reconciliation {
  matched: MatchPair[]
  /** In the bank, not in the system — money that moved and nobody recorded. */
  bankOnly: BankRow[]
  /** In the system, not in the bank — usually "not received yet". */
  systemOnly: SystemMove[]
  totals: {
    bankIn: number; bankOut: number
    systemIn: number; systemOut: number
    bankOnlyIn: number; bankOnlyOut: number
    systemOnlyIn: number; systemOnlyOut: number
  }
}

const daysBetween = (a: string, b: string) =>
  Math.round(Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000)

/**
 * The smallest set of movements that adds up to `target`, or null.
 *
 * The bank settles in batches and we do not: a day of Thai QR receipts arrives
 * as one credit, three cleaning payments go out as one transfer, and two halves
 * of a ฿250 broom are two expenses here and one debit there. Matching one to
 * one flagged every one of those as missing, which is 29 false alarms in two
 * months — noise that hides the one line that is genuinely unrecorded.
 *
 * Exhaustive over subsets, which is only safe because the candidates are one
 * day's movements of one sign. Capped at 14 to keep that true: beyond it the
 * search is abandoned rather than allowed to grow, and the line is reported
 * unmatched for a human to read.
 */
function subsetFor(target: number, pool: SystemMove[]): SystemMove[] | null {
  const cap = 14
  if (pool.length > cap) return null
  let best: SystemMove[] | null = null
  const n = pool.length
  for (let mask = 1; mask < (1 << n); mask++) {
    let sum = 0, count = 0
    for (let i = 0; i < n; i++) if (mask & (1 << i)) { sum += pool[i].amount; count++ }
    if (Math.abs(sum - target) >= 0.01) continue
    if (!best || count < best.length) {
      best = []
      for (let i = 0; i < n; i++) if (mask & (1 << i)) best.push(pool[i])
    }
  }
  return best
}

/**
 * Pair each bank line with the system movement — or movements — that claim it.
 *
 * Matched on amount first and date second, because the amount is exact and the
 * date is not: a payout keyed as the 25th can post on the 26th, and an expense
 * paid on Friday can clear on Monday. `windowDays` is how much drift counts as
 * the same event — exact dates are preferred, and each movement is claimed
 * once, so two ฿400 cleaning payments pair with two bank lines rather than both
 * with the first.
 *
 * One-to-one is tried for every line before any grouping, so a lump sum never
 * swallows movements that had exact partners of their own.
 */
export function reconcile(
  bank: BankRow[], system: SystemMove[], windowDays = 3,
): Reconciliation {
  const usedSystem = new Set<string>()
  const matched: MatchPair[] = []
  const days = daysBetween

  // Pass 1 — one bank line, one movement.
  const unmatchedBank: BankRow[] = []
  for (const b of bank) {
    const cands = system
      .filter(s => !usedSystem.has(s.id))
      .filter(s => Math.abs(s.amount - b.amount) < 0.01)
      .map(s => ({ s, gap: days(b.date, s.date) }))
      .filter(x => x.gap <= windowDays)
      .sort((x, y) => x.gap - y.gap)
    if (cands.length) {
      usedSystem.add(cands[0].s.id)
      matched.push({ bank: b, system: [cands[0].s], dayGap: cands[0].gap, grouped: false })
    } else unmatchedBank.push(b)
  }

  // Pass 2 — one bank line, several movements.
  const bankOnly: BankRow[] = []
  for (const b of unmatchedBank) {
    const pool = system
      .filter(s => !usedSystem.has(s.id))
      .filter(s => (s.amount > 0) === (b.amount > 0))
      .filter(s => days(b.date, s.date) <= windowDays)
    const hit = subsetFor(b.amount, pool)
    if (hit && hit.length > 1) {
      hit.forEach(s => usedSystem.add(s.id))
      matched.push({
        bank: b, system: hit, grouped: true,
        dayGap: Math.max(...hit.map(s => days(b.date, s.date))),
      })
    } else bankOnly.push(b)
  }
  matched.sort((a, b) => a.bank.date.localeCompare(b.bank.date) || a.bank.line - b.bank.line)

  const systemOnly = system.filter(s => !usedSystem.has(s.id))
  const sum = (xs: number[]) => round2(xs.reduce((a, n) => a + n, 0))
  return {
    matched, bankOnly, systemOnly,
    totals: {
      bankIn: sum(bank.filter(r => r.amount > 0).map(r => r.amount)),
      bankOut: sum(bank.filter(r => r.amount < 0).map(r => -r.amount)),
      systemIn: sum(system.filter(r => r.amount > 0).map(r => r.amount)),
      systemOut: sum(system.filter(r => r.amount < 0).map(r => -r.amount)),
      bankOnlyIn: sum(bankOnly.filter(r => r.amount > 0).map(r => r.amount)),
      bankOnlyOut: sum(bankOnly.filter(r => r.amount < 0).map(r => -r.amount)),
      systemOnlyIn: sum(systemOnly.filter(r => r.amount > 0).map(r => r.amount)),
      systemOnlyOut: sum(systemOnly.filter(r => r.amount < 0).map(r => -r.amount)),
    },
  }
}

// ── The same statement, as the PDF the bank actually hands you ─────────
//
// K-DEPOSIT's CSV is the clean input and nobody has it to hand: the file that
// arrives by email, and the one already saved in a folder every month, is the
// PDF. So this reads that instead of asking for an export nobody makes.
//
// Extracted PDF text is one value per line and a transaction is a fixed block:
//
//   01-08-26                          date
//   12:44                             time
//   ธุรกรรมต่างประเทศ                   channel
//   35,867.44                         BALANCE after this movement
//   Trade Ref no. IR26080100019313    detail (one line or several)
//   รับเงินธุรกรรม ตปท.                 the bank's own word for it
//   9,340.27                          amount
//
// Two things make this readable where the payout PDFs needed care. A block is
// anchored on a date followed by a time, which nothing else in the document
// is; and the amount is simply the first bare decimal after the detail, so the
// variable-length middle does not have to be counted.
//
// WHY THE HEADER TOTALS ARE NOT READ
//
// The summary box comes out of the columns interleaved — the three figures and
// their three labels arrive in an order that does not pair them, and in this
// file "ยอดยกไป" lands next to the deposits total rather than the closing
// balance. Guessing which is which would produce a confident wrong answer.
//
// It is not needed, because the PDF carries something better than its own
// totals: a running balance on EVERY line. A parse that dropped a row, doubled
// one, or misread a digit breaks the chain at that point, which is a stronger
// check than any pair of sums — and it says WHERE. The counts are read (they
// sit inside the label text, "รวมฝากเงิน 52 รายการ", where nothing can
// scramble them) and the closing balance is the last row's own.

const PDF_DATE = /^\d{2}-\d{2}-\d{2}$/
const PDF_TIME = /^\d{2}:\d{2}$/
const PDF_MONEY = /^-?[\d,]+\.\d{2}$/

export function parseBankStatementPdf(text: string): BankStatement {
  const L = String(text ?? '').split(/\r?\n/).map(l => l.trim())

  // The opening balance is the figure printed against ยอดยกมา, either side of
  // it depending on how the columns came out.
  let opening: number | null = null
  for (let i = 0; i < L.length; i++) {
    if (!/ยอดยกมา/.test(L[i])) continue
    const before = i > 0 && PDF_MONEY.test(L[i - 1]) ? money(L[i - 1]) : null
    const after = i + 1 < L.length && PDF_MONEY.test(L[i + 1]) ? money(L[i + 1]) : null
    opening = before ?? after
    if (opening != null) break
  }

  const countIn = /รวมฝากเงิน\s+(\d+)\s*รายการ/.exec(text)
  const countOut = /รวมถอนเงิน\s+(\d+)\s*รายการ/.exec(text)
  const period = /(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(text)
  const acctNo = /(\d{3}-\d-\d{5}-\d)/.exec(text)

  const rows: BankRow[] = []
  let i = 0
  while (i < L.length - 4) {
    if (!(PDF_DATE.test(L[i]) && PDF_TIME.test(L[i + 1]))) { i++; continue }
    const date = thaiShortDate(L[i])
    const balance = PDF_MONEY.test(L[i + 3]) ? money(L[i + 3]) : null
    if (!date || balance == null) { i++; continue }

    // Everything up to the next bare decimal is the description; its LAST line
    // is the bank's own name for the movement and the rest is the detail.
    const mid: string[] = []
    let j = i + 4
    while (j < L.length && !PDF_MONEY.test(L[j])) { if (L[j]) mid.push(L[j]); j++ }
    if (j >= L.length) break

    rows.push({
      line: i + 1,
      date,
      time: L[i + 1],
      kind: mid.length ? mid[mid.length - 1] : '',
      channel: L[i + 2] || null,
      detail: mid.slice(0, -1).join(' / ') || null,
      // Sign comes from the balance chain below; the PDF prints no sign and
      // has no separate in/out columns to read one from.
      amount: money(L[j]) ?? 0,
      balance,
    })
    i = j + 1
  }

  // In or out is decided by which one the balance actually did. A row that
  // fits neither keeps amount 0 so it can never be counted as money, and the
  // broken chain is reported by verifyStatement.
  let run = opening
  for (const r of rows) {
    const amt = Math.abs(r.amount)
    if (run != null && r.balance != null) {
      if (Math.abs(round2(run + amt) - r.balance) < 0.005) r.amount = amt
      else if (Math.abs(round2(run - amt) - r.balance) < 0.005) r.amount = -amt
      else r.amount = 0
    }
    run = r.balance ?? run
  }

  return {
    account: (/ชื่อบัญชี\s*\n?\s*(.+)/.exec(text)?.[1] ?? '').split('1034/')[0].trim() || null,
    accountNo: acctNo ? acctNo[1] : null,
    periodFrom: period ? `${period[3]}-${period[2]}-${period[1]}` : null,
    periodTo: period ? `${period[6]}-${period[5]}-${period[4]}` : null,
    opening,
    // The last row's own balance, not the header's — see above.
    closing: rows.length ? rows[rows.length - 1].balance : null,
    // Deliberately absent: the header pairs its figures unreliably, and the
    // chain plus the counts prove the parse without them.
    statedIn: null,
    statedOut: null,
    statedInCount: countIn ? Number(countIn[1]) : null,
    statedOutCount: countOut ? Number(countOut[1]) : null,
    rows,
  }
}
