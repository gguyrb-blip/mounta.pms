'use client'
// Re-read a chat when the server says it changed — without polling.
//
// The server pings a Supabase Realtime broadcast channel after every saved
// message (lib/guest-chat.ts ping). This hook listens on that channel and calls
// `onPing`. It also calls it when the tab comes back into view, because a
// phone that slept may have dropped the socket and missed a ping.
//
// Only if the channel cannot connect at all (Realtime switched off for the
// project, a network that blocks websockets) does it fall back to asking every
// `fallbackMs`, and then only while the tab is visible.
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

export type PingState = 'off' | 'connecting' | 'live' | 'fallback'

export function useChatPing(
  channel: string | null | undefined,
  onPing: (payload: Record<string, unknown>) => void,
  fallbackMs = 30_000,
  event = 'chat',
): PingState {
  const cb = useRef(onPing)
  cb.current = onPing
  const [state, setState] = useState<PingState>('off')

  useEffect(() => {
    if (!channel) { setState('off'); return }
    let poll: ReturnType<typeof setInterval> | null = null
    let giveUp: ReturnType<typeof setTimeout> | null = null
    const startFallback = () => {
      setState('fallback')
      if (!poll) poll = setInterval(() => { if (!document.hidden) cb.current({}) }, fallbackMs)
    }
    const stopFallback = () => { if (poll) { clearInterval(poll); poll = null } }

    let ch: ReturnType<ReturnType<typeof createClient>['channel']> | null = null
    let supabase: ReturnType<typeof createClient> | null = null
    try {
      supabase = createClient()
      setState('connecting')
      giveUp = setTimeout(startFallback, 12_000)
      ch = supabase.channel(channel)
        .on('broadcast', { event }, ({ payload }) => cb.current((payload ?? {}) as Record<string, unknown>))
        .subscribe(status => {
          if (status === 'SUBSCRIBED') {
            if (giveUp) { clearTimeout(giveUp); giveUp = null }
            stopFallback(); setState('live')
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            startFallback()
          }
        })
    } catch {
      startFallback()
    }

    const onVisible = () => { if (!document.hidden) cb.current({}) }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      if (giveUp) clearTimeout(giveUp)
      stopFallback()
      if (ch && supabase) void supabase.removeChannel(ch)
    }
  }, [channel, fallbackMs, event])

  return state
}
