// Desk hours for the guest chat, Bangkok time. Its own file so the stay pass
// (a client page) can print them without pulling in lib/guest-chat's crypto.
export const CHAT_HOURS = { from: 8, to: 20 }
export const chatHoursText = () =>
  `${String(CHAT_HOURS.from).padStart(2, '0')}:00–${String(CHAT_HOURS.to).padStart(2, '0')}:00`
