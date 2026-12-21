'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

// The room-by-room view has been merged into the unified SOP working page.
// Redirect any old links / bookmarks to /clean/sop.
export default function CleanRoomsRedirect() {
  const router = useRouter()
  useEffect(() => { router.replace('/clean/sop') }, [router])
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#F1F5FA', fontFamily: 'system-ui', color: '#8497B0' }}>
      กำลังเปิดคู่มือ…
    </div>
  )
}
