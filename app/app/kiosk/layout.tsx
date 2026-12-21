import { CheckInProvider } from '@/lib/checkin-context'
import { WalkInProvider } from '@/lib/walkin-context'

export default function KioskLayout({ children }: { children: React.ReactNode }) {
  return (
    <CheckInProvider>
      <WalkInProvider>
        {children}
      </WalkInProvider>
    </CheckInProvider>
  )
}
