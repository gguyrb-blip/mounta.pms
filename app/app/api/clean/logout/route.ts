// POST /api/clean/logout — clear housekeeper session cookie
import { NextResponse } from 'next/server'

export async function POST() {
  const res = NextResponse.json({ ok: true })
  res.cookies.set('hk_session', '', {
    httpOnly: true,
    path: '/',
    maxAge: 0,
  })
  return res
}
