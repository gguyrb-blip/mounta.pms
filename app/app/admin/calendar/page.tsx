import { redirect } from 'next/navigation'

// Calendar + Rates were merged into one all-in-one "Calendar" page (lives at
// /admin/rates). Keep this route as a redirect for old links/bookmarks.
export default function CalendarRedirect() {
  redirect('/admin/rates')
}
