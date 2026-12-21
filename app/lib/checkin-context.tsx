'use client'
import React, { createContext, useContext, useReducer, useEffect } from 'react'
import type { CheckInState, Booking, Locker } from './types'

type Action =
  | { type: 'SET_REF';       bookingRef: string }
  | { type: 'SET_BOOKING';   booking: Booking }
  | { type: 'SET_SIGNATURE'; signatureData: string }
  | { type: 'SET_LOCKER';    locker: Locker }
  | { type: 'RESET' }

const STORAGE_KEY = 'sann_checkin_state'

const initial: CheckInState = {
  bookingRef: '',
  booking: null,
  signatureData: null,
  lockerAssigned: null,
}

function reducer(state: CheckInState, action: Action): CheckInState {
  switch (action.type) {
    case 'SET_REF':       return { ...state, bookingRef: action.bookingRef }
    case 'SET_BOOKING':   return { ...state, booking: action.booking }
    case 'SET_SIGNATURE': return { ...state, signatureData: action.signatureData }
    case 'SET_LOCKER':    return { ...state, lockerAssigned: action.locker }
    case 'RESET':         return initial
    default:              return state
  }
}

const Ctx = createContext<{
  state: CheckInState
  dispatch: React.Dispatch<Action>
} | null>(null)

export function CheckInProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial, () => {
    if (typeof window === 'undefined') return initial
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      return saved ? JSON.parse(saved) : initial
    } catch { return initial }
  })

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  }, [state])

  return <Ctx.Provider value={{ state, dispatch }}>{children}</Ctx.Provider>
}

export function useCheckIn() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useCheckIn must be inside CheckInProvider')
  return ctx
}
