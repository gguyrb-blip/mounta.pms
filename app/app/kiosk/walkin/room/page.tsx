'use client'
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { ArrowLIcon, ArrowRIcon } from '@/components/kiosk/icons'
import { useWalkIn } from '@/lib/walkin-context'
import type { Room, RoomType } from '@/lib/types'

const STEPS = ['Stay', 'Room', 'Bed', 'You', 'Pay']

const ROOM_META: Record<RoomType, { name: string; sub: string; tags: string[]; badge?: string }> = {
  mixed_dorm:    { name: 'Mixed dorm',    sub: '6 bunks · shared bath',  tags: ['Lockers','Reading lamps','A/C'] },
  female_dorm:   { name: 'Female dorm',   sub: '4 bunks · ladies only',  tags: ['Lockers','Vanity','A/C'], badge: 'Popular' },
  male_dorm:     { name: 'Male dorm',     sub: 'Bunks · gents only',    tags: ['Lockers','A/C'], badge: '' },
  private_twin:  { name: 'Private twin',  sub: '2 beds · private bath',  tags: ['Private bath','Desk','A/C'] },
  private_queen: { name: 'Private queen', sub: '1 queen · private bath', tags: ['Balcony','Private bath','A/C'] },
}

export default function WalkRoomPage() {
  const router = useRouter()
  const { state, dispatch } = useWalkIn()
  const [rooms, setRooms] = useState<Room[]>([])
  const [selected, setSelected] = useState<Room | null>(null)
  const [state_, setState_] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    let live = true
    fetch('/api/rooms')
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then(({ rooms: data }) => {
        if (!live) return
        const seen = new Set<RoomType>()
        const unique = (data ?? []).filter((r: Room) => { if (seen.has(r.type)) return false; seen.add(r.type); return true })
        setRooms(unique); setState_('ready')
      })
      .catch(() => { if (live) setState_('failed') })
    return () => { live = false }
  }, [])

  function proceed() {
    if (!selected) return
    dispatch({ type: 'SET_ROOM', roomId: selected.id, roomType: selected.type as RoomType })
    router.push('/kiosk/walkin/bed')
  }

  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sann-chip" style={{ background: 'var(--sann-terracotta-soft)', color: 'var(--sann-terracotta)', borderColor: 'transparent' }}>Walk-in booking</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Step 2 of 5 · Room type</span>
        </div>
        <StepDots total={5} current={1} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 38, lineHeight: 1.1 }}>Pick your <em>room type</em></div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', marginTop: 6 }}>{state.nights} nights · prices per night, taxes included</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span className="sann-chip dot" style={{ color: 'var(--sann-success)' }}>Available</span>
            <span className="sann-chip dot" style={{ color: 'var(--sann-muted)' }}>Sold out</span>
          </div>
        </div>

        {state_ === 'loading' && (
          <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-heading)' }}>Loading room types…</div>
        )}
        {state_ === 'failed' && (
          <div style={{
            padding: '16px 20px', borderRadius: 'var(--r-md)', fontSize: 'var(--fs-body)', lineHeight: 1.6,
            background: 'rgba(168,69,59,.07)', border: '1px solid rgba(168,69,59,.35)', color: 'var(--sann-danger)',
          }}>
            Could not load the room types. Check the connection and try again — or take this
            booking at the desk.
          </div>
        )}
        {state_ === 'ready' && rooms.length === 0 && (
          <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-heading)' }}>
            No room types are set up for this property yet.
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 14 }}>
          {rooms.map(room => {
            const meta = ROOM_META[room.type as RoomType] ?? { name: room.type, sub: '', tags: [] }
            const isSelected = selected?.id === room.id
            return (
              <button key={room.id} onClick={() => setSelected(room)} style={{
                background: 'var(--sann-card)', borderRadius: 'var(--r-lg)', padding: 0,
                border: '1px solid ' + (isSelected ? 'var(--sann-terracotta)' : 'var(--sann-line)'),
                boxShadow: isSelected ? '0 0 0 3px rgba(178,61,29,.08), var(--shadow-sm)' : 'var(--shadow-sm)',
                display: 'grid', gridTemplateColumns: '140px 1fr', overflow: 'hidden', cursor: 'pointer',
                textAlign: 'left', transition: 'all .15s',
              }}>
                <div style={{
                  background: 'repeating-linear-gradient(135deg, #EBE1D6 0 14px, #E0D4C5 14px 28px)',
                  display: 'flex', alignItems: 'flex-end', padding: 8,
                  fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', color: '#6F6258', textTransform: 'uppercase', letterSpacing: '.04em',
                }}>
                  {room.type.toUpperCase().replace('_', ' ')}
                </div>
                <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500 }}>{meta.name}</div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{meta.sub}</div>
                    </div>
                    {meta.badge && <span className="sann-chip" style={{ background: 'var(--sann-terracotta-soft)', color: 'var(--sann-terracotta)', borderColor: 'transparent', fontSize: 'var(--fs-micro)' }}>{meta.badge}</span>}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {meta.tags.map(t => <span key={t} style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>· {t}</span>)}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 'auto' }}>
                    <div>
                      <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-title)', fontWeight: 500 }}>฿ {room.price_per_night}</span>
                      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginLeft: 4 }}>/night</span>
                    </div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-success)' }}>Available</div>
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <KioskFooter
        left={<button className="sann-btn ghost" onClick={() => router.back()}><ArrowLIcon size={18} /> Back</button>}
        right={
          <button className="sann-btn primary" disabled={!selected} onClick={proceed}>
            {selected ? `${ROOM_META[selected.type as RoomType]?.name} · ฿ ${selected.price_per_night * state.nights}` : 'Select a room'} <ArrowRIcon size={18} color="#fff" />
          </button>
        }
      />
    </KioskFrame>
  )
}
