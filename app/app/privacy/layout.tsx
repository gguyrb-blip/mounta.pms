// A guest page: its Thai is set in LINE Seed Sans TH (components/guest-font).
import { GuestFont } from '@/components/guest-font'

export default function Layout({ children }: { children: React.ReactNode }) {
  return <GuestFont>{children}</GuestFont>
}
