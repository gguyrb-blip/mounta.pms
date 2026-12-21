'use client'
// Sasani on Settings: the on/off switch for the booking chat, the daily
// message limit, and the facts she may tell guests.
//
// Where she shows depends on the place: a hostel's Sasani is on its /stay page
// and in the chat on sannstay.com; the house has no /stay page, so its switch
// decides whether the website's chat can book the house.
//
// It saves on its own, not with the page's "Save changes": a switch should do
// what it says the moment it is flipped, and turning a public chat off must
// never depend on someone scrolling down to a second button.
import React, { useCallback, useEffect, useState } from 'react'

interface State {
  migrated: boolean
  enabled?: boolean
  daily_limit?: number
  used_today?: number
  notes?: string
  key_set: boolean
  hostel?: boolean
  model?: string
  advisor?: string
}

interface Funnel { migrated: boolean; from: string; totals: Record<string, number> }

/**
 * The last seven days of her funnel (lib/sasani-stats): who opened the chat,
 * who started a check-in or walk-in there or in the form, and who finished.
 * The form is beside the chat on purpose — "is the chat used?" only means
 * something next to how many did the same thing the other way.
 */
function FunnelBlock({ f }: { f: Funnel }) {
  if (!f.migrated) {
    return (
      <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '10px 13px', fontSize: 'var(--fs-caption)', lineHeight: 1.6 }}>
        Run migration <b>099_sasani_daily.sql</b> in Supabase to start counting chat vs form check-ins.
      </div>
    )
  }
  const n = (k: string) => f.totals[k] ?? 0
  const cell: React.CSSProperties = { padding: '6px 8px', borderTop: '1px solid var(--sann-line)', fontFamily: 'var(--ff-mono)', textAlign: 'right' }
  const head: React.CSSProperties = { padding: '0 8px 6px', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600, textAlign: 'right' }
  const row = (label: string, key: 'checkin' | 'walkin') => (
    <tr>
      <td style={{ ...cell, fontFamily: 'inherit', textAlign: 'left' }}>{label}</td>
      <td style={cell}>{n(`${key}_start_chat`)} → <b>{n(`${key}_done_chat`)}</b></td>
      <td style={cell}>{n(`${key}_start_form`)} → <b>{n(`${key}_done_form`)}</b></td>
    </tr>
  )
  return (
    <div style={{ background: 'var(--sann-bg)', border: '1px solid var(--sann-line)', borderRadius: 10, padding: '12px 14px', fontSize: 'var(--fs-small)' }}>
      <div style={{ fontWeight: 700, marginBottom: 2 }}>Last 7 days</div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 10 }}>
        {/* /stay opens on her chat, so this is everyone who reached the page
            and picked a language with her on. */}
        Saw the chat <b style={{ color: 'var(--sann-ink)' }}>{n('chat_open')}</b> · questions asked{' '}
        <b style={{ color: 'var(--sann-ink)' }}>{n('message_stay')}</b> on /stay, <b style={{ color: 'var(--sann-ink)' }}>{n('message_site')}</b> on sannstay.com
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={{ ...head, textAlign: 'left' }}>started → finished</th>
            <th style={head}>In the chat</th>
            <th style={head}>In the form</th>
          </tr>
        </thead>
        <tbody>
          {row('Check-in', 'checkin')}
          {row('Walk-in', 'walkin')}
        </tbody>
      </table>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 8, lineHeight: 1.5 }}>
        Counted since {f.from} (Bangkok). A start is counted once per browser tab; a finish when the guest has their code.
      </div>
    </div>
  )
}

const titleStyle: React.CSSProperties ={ fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 4, color: 'var(--sann-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }
const inputStyle: React.CSSProperties = { padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--sann-bg)', color: 'var(--sann-ink)' }

export function SasaniCard({ propertyId }: { propertyId: string | null }) {
  const [s, setS] = useState<State | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<'' | 'switch' | 'save'>('')
  const [limit, setLimit] = useState('')
  const [notes, setNotes] = useState('')
  const [saved, setSaved] = useState(false)
  // Kept apart from `s`: a save answers with the settings only.
  const [funnel, setFunnel] = useState<Funnel | null>(null)

  const load = useCallback(async () => {
    if (!propertyId) return
    setErr('')
    try {
      const r = await fetch(`/api/admin/sasani?property_id=${propertyId}`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `Could not load (HTTP ${r.status})`)
      setS(j); setLimit(String(j.daily_limit ?? '')); setNotes(j.notes ?? '')
      setFunnel(j.funnel ?? null)
    } catch (e) { setErr((e as Error).message) }
  }, [propertyId])
  useEffect(() => { setS(null); void load() }, [load])

  async function put(body: Record<string, unknown>, kind: 'switch' | 'save') {
    if (!propertyId) return
    setBusy(kind); setErr('')
    try {
      const r = await fetch('/api/admin/sasani', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ property_id: propertyId, ...body }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `Could not save (HTTP ${r.status})`)
      setS(j)
      if (kind === 'save') { setSaved(true); setTimeout(() => setSaved(false), 2000) }
    } catch (e) { setErr((e as Error).message) } finally { setBusy('') }
  }

  function flip() {
    if (!s) return
    const next = !s.enabled
    if (next && !confirm(
      'Turn Sasani on?\n\n'
      + (s.hostel === false
        ? 'The chat on sannstay.com will check this house\u2019s dates, quote the price and book it '
        : 'Guests on app.sannstay.com/stay and sannstay.com will see a chat that checks availability, quotes prices and creates bookings ')
      + '(held for 30 minutes until paid).',
    )) return
    void put({ enabled: next }, 'switch')
  }

  // What stands between "on" and her actually appearing on /stay. Each one is
  // a reason the switch alone would not be enough.
  const blockers: string[] = []
  if (s && !s.migrated) blockers.push('Run migration 092_sasani_assistant.sql in Supabase first.')
  if (s && !s.key_set) blockers.push('ANTHROPIC_API_KEY is not set on the server.')
  if (s?.migrated && s.daily_limit === 0) blockers.push('Daily limit is 0, so she will not answer.')
  const live = !!s?.migrated && !!s.enabled && blockers.length === 0
  const dirty = !!s?.migrated && (limit !== String(s.daily_limit ?? '') || notes !== (s.notes ?? ''))

  return (
    <div className="sann-card" style={{ padding: '20px 24px' }}>
      <div style={titleStyle}>Sasani · booking assistant</div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 14, lineHeight: 1.6 }}>
        {s?.hostel === false
          ? <>Lets the chat on <b>sannstay.com</b> book this house: it checks the dates, quotes the exact price (cleaning fee and minimum stay included) and books it —
            the same 30-minute hold and pay link as a website booking. Off until you turn it on.</>
          : <>A chat on <b>app.sannstay.com/stay</b> and <b>sannstay.com</b> that checks free beds and rooms, quotes the exact price and books —
            the same 30-minute hold and pay link as a website booking. Off until you turn it on.</>}
      </div>

      {err && (
        <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 10, padding: '10px 13px', fontSize: 'var(--fs-caption)', marginBottom: 12 }}>{err}</div>
      )}
      {!s && !err && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>Checking…</div>}

      {s && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 7,
              background: live ? '#ECFDF3' : s.enabled ? '#FFFBEB' : 'var(--sann-bg-2)',
              border: `1px solid ${live ? '#A7F3D0' : s.enabled ? '#FDE68A' : 'var(--sann-line)'}`,
              color: live ? '#067647' : s.enabled ? '#B45309' : 'var(--sann-muted)',
              borderRadius: 9, padding: '7px 12px', fontSize: 'var(--fs-small)', fontWeight: 700,
            }}>
              {live ? (s.hostel === false ? '● On — books this house on sannstay.com' : '● On — showing on /stay and sannstay.com') : s.enabled ? '⚠ On, but not showing' : '○ Off'}
            </div>
            {s.migrated && (
              <button type="button" className={s.enabled ? 'sann-btn secondary' : 'sann-btn'} onClick={flip}
                disabled={!!busy} style={{ fontSize: 'var(--fs-caption)' }}>
                {busy === 'switch' ? 'Saving…' : s.enabled ? 'Turn off' : 'Turn on'}
              </button>
            )}
          </div>

          {blockers.length > 0 && (
            <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '10px 13px', fontSize: 'var(--fs-caption)', lineHeight: 1.6, marginBottom: 14 }}>
              {blockers.map(b => <div key={b}>⚠ {b}</div>)}
            </div>
          )}

          {s.migrated && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ background: 'var(--sann-bg)', border: '1px solid var(--sann-line)', borderRadius: 10, padding: '12px 14px', fontSize: 'var(--fs-small)' }}>
                Messages today <b style={{ fontSize: 'var(--fs-heading)', fontFamily: 'var(--ff-mono)' }}>{s.used_today ?? 0}</b>
                <span style={{ color: 'var(--sann-muted)' }}> / {s.daily_limit ?? 0}</span>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>
                  Every guest message counts once. At the limit she hands guests to LINE / WhatsApp until midnight (Bangkok time).
                  {s.hostel === false && ' The website’s chat speaks for both places and is counted on the hostel while the hostel’s Sasani is on.'}
                </div>
                {s.model && (
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--sann-line)' }}>
                    Answers with <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-ink)' }}>{s.model}</span>
                    {s.advisor && s.advisor !== 'off' && <> · asks <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-ink)' }}>{s.advisor}</span> for advice on hard questions</>}
                  </div>
                )}
              </div>

              {/* The funnel is the hostel's: the house has no /stay page. */}
              {funnel && s.hostel !== false && <FunnelBlock f={funnel} />}

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }}>Daily message limit (0–5000)</span>
                <input type="number" min={0} max={5000} value={limit} onChange={e => setLimit(e.target.value)}
                  style={{ ...inputStyle, fontFamily: 'var(--ff-mono)', maxWidth: 160 }} />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }}>
                  What she may tell guests — one fact per line
                </span>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={9} maxLength={6000}
                  style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.55 }} />
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.5 }}>
                  Prices, free beds, check-in and check-out times come from the system. Anything not written here or in Property info, she does not claim — she says so and gives the LINE ID and phone number instead.
                  Never put door codes or key-box numbers here.
                </span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <button type="button" className="sann-btn secondary" disabled={!dirty || !!busy}
                  onClick={() => void put({ daily_limit: limit === '' ? 0 : Number(limit), notes }, 'save')}
                  style={{ fontSize: 'var(--fs-caption)', opacity: dirty ? 1 : .5 }}>
                  {busy === 'save' ? 'Saving…' : 'Save Sasani'}
                </button>
                {saved && <span style={{ fontSize: 'var(--fs-caption)', color: '#16A34A', fontWeight: 600 }}>✓ Saved</span>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
