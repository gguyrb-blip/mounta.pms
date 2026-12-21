'use client'
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { ArrowLIcon, ArrowRIcon, BedIcon, CheckIcon, WifiIcon, SparkIcon } from '@/components/kiosk/icons'
import { useWalkIn } from '@/lib/walkin-context'
import type { Bed } from '@/lib/types'

type BedWithFree = Bed & { free?: boolean }

const STEPS = ['Stay', 'Room', 'Bed', 'You', 'Pay']

export default function WalkBedPage() {
  const router = useRouter()
  const { state, dispatch } = useWalkIn()
  const [beds, setBeds] = useState<BedWithFree[]>([])
  const [selected, setSelected] = useState<BedWithFree | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    if (!state.selectedRoomId) { router.replace('/kiosk/walkin/room'); return }
    const q = new URLSearchParams({ room_id: state.selectedRoomId })
    if (state.checkInDate && state.checkOutDate) { q.set('from', state.checkInDate); q.set('to', state.checkOutDate) }
    let live = true
    fetch(`/api/beds?${q.toString()}`)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then(({ beds: data }) => { if (live) { setBeds((data ?? []) as BedWithFree[]); setLoadState('ready') } })
      .catch(() => { if (live) setLoadState('failed') })
    return () => { live = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function proceed() {
    if (!selected) return
    dispatch({ type: 'SET_BED', bedId: selected.id, bedCode: selected.bed_code })
    router.push('/kiosk/walkin/guest')
  }

  const available = beds.filter(b => b.free)
  const taken = beds.filter(b => !b.free)
  const totalPrice = state.nights * (state.totalAmount / state.nights || 490) + 80 + 40

  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sann-chip" style={{ background: 'var(--sann-terracotta-soft)', color: 'var(--sann-terracotta)', borderColor: 'transparent' }}>Walk-in booking</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Step 3 of 5 · Bed</span>
        </div>
        <StepDots total={5} current={2} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1fr 300px', gap: 32 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 38, lineHeight: 1.1 }}>Choose your <em>bed</em></div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', marginTop: 6 }}>
              {state.selectedRoomType?.replace('_', ' ')} · {state.nights} night{state.nights !== 1 ? 's' : ''}
            </div>
          </div>

          {/* Bed grid */}
          <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 24, flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Available beds</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <span className="sann-chip dot" style={{ color: 'var(--sann-success)' }}>Available</span>
                <span className="sann-chip dot" style={{ color: 'var(--sann-terracotta)' }}>Taken</span>
              </div>
            </div>
            {loadState === 'loading' && (
              <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>Loading beds…</div>
            )}
            {loadState === 'failed' && (
              <div style={{
                padding: '14px 16px', borderRadius: 'var(--r-md)', fontSize: 'var(--fs-body)', lineHeight: 1.6,
                background: 'rgba(168,69,59,.07)', border: '1px solid rgba(168,69,59,.35)', color: 'var(--sann-danger)',
              }}>
                Could not load the beds. Check the connection and try again — or take this booking
                at the desk. Do not assign a bed from memory: another channel may already have it.
              </div>
            )}
            {loadState === 'ready' && beds.length === 0 && (
              <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>
                No beds in this room for these dates.
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {beds.map(bed => {
                const isAvail = !!bed.free
                const isPicked = selected?.id === bed.id
                return (
                  <button key={bed.id} disabled={!isAvail}
                    onClick={() => setSelected(isPicked ? null : bed)}
                    style={{
                      width: 110, height: 90, borderRadius: 14, cursor: isAvail ? 'pointer' : 'not-allowed',
                      background: isPicked ? 'var(--sann-ink)' : isAvail ? 'rgba(92,122,79,.08)' : 'rgba(178,61,29,.08)',
                      border: '2px solid ' + (isPicked ? 'var(--sann-ink)' : isAvail ? 'var(--sann-success)' : 'var(--sann-terracotta)'),
                      color: isPicked ? '#fff' : 'var(--sann-ink)',
                      display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 10,
                      opacity: isAvail ? 1 : 0.55,
                      transition: 'all .15s',
                    }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', fontWeight: 500 }}>{bed.bed_code}</span>
                      {isPicked && <div style={{ width: 20, height: 20, borderRadius: '50%', background: 'var(--sann-success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CheckIcon size={12} color="#fff" /></div>}
                    </div>
                    <div style={{ height: 7, background: isPicked ? 'rgba(255,255,255,.3)' : isAvail ? 'var(--sann-success)' : 'var(--sann-terracotta)', opacity: .5, borderRadius: 3 }} />
                    <div style={{ fontSize: 'var(--fs-caption)', opacity: .8 }}>
                      {isPicked ? 'You · ' + bed.position : isAvail ? `${bed.position}` : 'Taken'}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Selected bed panel */}
        <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Selected</div>
          {selected ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ width: 48, height: 48, borderRadius: 12, background: 'var(--sann-success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <BedIcon size={22} color="#fff" />
                </div>
                <div>
                  <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-title)', fontWeight: 500 }}>{selected.bed_code}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{selected.position} bunk</div>
                </div>
              </div>
              <div style={{ height: 1, background: 'var(--sann-line)' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[['Reading lamp + USB', SparkIcon], ['Locker under bed', BedIcon], ['Wifi 280 Mbps', WifiIcon]].map(([label, Icon], i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 'var(--fs-small)' }}>
                    <span style={{ color: 'var(--sann-muted)' }}>{label as string}</span>
                  </div>
                ))}
              </div>
              <div style={{ flex: 1 }} />
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--sann-bg-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div>
                  <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', letterSpacing: '.1em' }}>{state.nights} NIGHTS</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>incl. tax + linen</div>
                </div>
                <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-title)', fontWeight: 500 }}>฿ {state.totalAmount.toLocaleString()}</div>
              </div>
            </>
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>
              Tap a green bed to select
            </div>
          )}
        </div>
      </div>

      <KioskFooter
        left={<button className="sann-btn ghost" onClick={() => router.back()}><ArrowLIcon size={18} /> Back</button>}
        right={
          <button className="sann-btn primary" disabled={!selected} onClick={proceed}>
            Continue {selected ? `with bed ${selected.bed_code}` : ''} <ArrowRIcon size={18} color="#fff" />
          </button>
        }
      />
    </KioskFrame>
  )
}
