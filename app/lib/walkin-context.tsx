'use client'
import React, { createContext, useContext, useReducer, useEffect } from 'react'
import type { WalkInState, RoomType, Locker } from './types'

type Action =
  | { type: 'SET_NIGHTS';     nights: number; checkInDate: string; checkOutDate: string; totalAmount: number }
  | { type: 'SET_ROOM';       roomId: string; roomType: RoomType }
  | { type: 'SET_BED';        bedId: string; bedCode: string }
  | { type: 'SET_GUEST';      data: Partial<WalkInState> }
  | { type: 'SET_PAYMENT';    method: WalkInState['paymentMethod']; ref: string }
  | { type: 'SET_SIGNATURE';  signatureData: string }
  | { type: 'SET_LOCKER';     locker: Locker }
  | { type: 'RESET' }

const STORAGE_KEY = 'sann_walkin_state'

const today = new Date().toISOString().slice(0, 10)
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10)

const initial: WalkInState = {
  nights: 1,
  checkInDate: today,
  checkOutDate: tomorrow,
  selectedRoomId: null,
  selectedRoomType: null,
  selectedBedId: null,
  selectedBedCode: null,
  guestName: '',
  guestNationality: '',
  guestDob: '',
  guestPhone: '',
  guestEmail: '',
  passportNumber: '',
  tm30Consent: false,
  paymentMethod: null,
  paymentRef: null,
  totalAmount: 0,
  signatureData: null,
  lockerAssigned: null,
}

function reducer(state: WalkInState, action: Action): WalkInState {
  switch (action.type) {
    case 'SET_NIGHTS':    return { ...state, nights: action.nights, checkInDate: action.checkInDate, checkOutDate: action.checkOutDate, totalAmount: action.totalAmount }
    case 'SET_ROOM':      return { ...state, selectedRoomId: action.roomId, selectedRoomType: action.roomType }
    case 'SET_BED':       return { ...state, selectedBedId: action.bedId, selectedBedCode: action.bedCode }
    case 'SET_GUEST':     return { ...state, ...action.data }
    case 'SET_PAYMENT':   return { ...state, paymentMethod: action.method, paymentRef: action.ref }
    case 'SET_SIGNATURE': return { ...state, signatureData: action.signatureData }
    case 'SET_LOCKER':    return { ...state, lockerAssigned: action.locker }
    case 'RESET':         return initial
    default:              return state
  }
}

const Ctx = createContext<{
  state: WalkInState
  dispatch: React.Dispatch<Action>
} | null>(null)

export function WalkInProvider({ children }: { children: React.ReactNode }) {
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

export function useWalkIn() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useWalkIn must be inside WalkInProvider')
  return ctx
}
