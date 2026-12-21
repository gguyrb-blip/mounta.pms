// The "probably the same person" line under a guest search result.
//
// Text only, because it sits inside the row's own <button> — a link in there
// would be a second click target nobody can hit on a phone. The merge itself
// lives on the guest profile; this only says where.
import React from 'react'

export interface SameAs { id: string; full_name: string; reason: string }

export function LikelySame({ sameAs }: { sameAs?: SameAs[] | null }) {
  if (!sameAs?.length) return null
  return (
    <div style={{
      marginTop: 4, fontSize: 'var(--fs-caption)', lineHeight: 1.45,
      color: '#8A5A12', background: '#FDF3E3', borderRadius: 6, padding: '3px 8px',
    }}>
      ⚠ น่าจะคนเดียวกับ {sameAs.map(s => `${s.full_name} (${s.reason})`).join(', ')}
      {' '}— รวมรายชื่อได้ในหน้าโปรไฟล์แขก
    </div>
  )
}
