// lib/cors.ts — CORS helper for public endpoints called by the marketing website
import { NextRequest, NextResponse } from 'next/server'
import { SITE_URL } from '@/lib/brand'

// Origins allowed to call /api/public/*
const ALLOWED_ORIGINS = [
  SITE_URL,
  SITE_URL.replace('://', '://www.'),
  ...(process.env.CORS_EXTRA_ORIGINS ?? '').split(',').map(o => o.trim()).filter(Boolean),
  'http://localhost:3000',
  'http://localhost:3001',
]

export function corsHeaders(req: NextRequest): Record<string, string> {
  const origin = req.headers.get('origin') ?? ''
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  }
}

// JSON response with CORS headers attached
export function corsJson(req: NextRequest, body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: corsHeaders(req) })
}

// Preflight handler
export function preflight(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) })
}
