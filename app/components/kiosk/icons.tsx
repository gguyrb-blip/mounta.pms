import React from 'react'

interface IconProps {
  size?: number
  color?: string
  className?: string
}

function Icon(d: React.ReactNode, sw = 1.5) {
  return function SvgIcon({ size = 20, color = 'currentColor', className }: IconProps) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
        stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"
        className={className} aria-hidden>
        {d}
      </svg>
    )
  }
}

export const QRIcon = Icon(<g><rect x="3.5" y="3.5" width="6" height="6" rx="1"/><rect x="14.5" y="3.5" width="6" height="6" rx="1"/><rect x="3.5" y="14.5" width="6" height="6" rx="1"/><path d="M14.5 14.5h3v3M20.5 17.5v3h-3M14.5 20.5h0M17.5 14.5h0M20.5 14.5h0M14.5 17.5h0M20.5 20.5h0"/></g>)
export const PhoneIcon = Icon(<path d="M6.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5Zm4 14h3"/>)
export const TicketIcon = Icon(<path d="M3.5 8.5a1.5 1.5 0 0 1 1.5-1.5h14a1.5 1.5 0 0 1 1.5 1.5v2a2 2 0 0 0 0 4v2a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 16.5v-2a2 2 0 0 0 0-4v-2Z"/>)
export const HelpIcon = Icon(<g><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.7-2.5 2-2.5 3.5M12 16.5h.01"/></g>)
export const WalkIcon = Icon(<path d="M14 4.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm-1.5 3 2-1 2 3 2.5.7m-9 8 1.5-4 2 2v4m-2.5-9 3-2 2 2.5"/>)
export const BedIcon = Icon(<path d="M3.5 16.5v-7a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v7M3.5 16.5h17M3.5 13h17M7 13V11a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2M3.5 19v-2.5M20.5 19v-2.5"/>)
export const CardIcon = Icon(<g><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M2.5 10h19M6 14.5h3"/></g>)
export const CheckIcon = Icon(<path d="m4.5 12 5 5 10-10"/>)
export const XIcon = Icon(<path d="m5 5 14 14M19 5 5 19"/>)
export const ArrowRIcon = Icon(<path d="M4.5 12h15m-5-5 5 5-5 5"/>)
export const ArrowLIcon = Icon(<path d="M19.5 12h-15m5-5-5 5 5 5"/>)
export const PlusIcon = Icon(<path d="M12 4.5v15M4.5 12h15"/>)
export const UserIcon = Icon(<g><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20.5a7 7 0 0 1 14 0"/></g>)
export const GlobeIcon = Icon(<g><circle cx="12" cy="12" r="9"/><path d="M3.5 12h17M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></g>)
export const ClockIcon = Icon(<g><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></g>)
export const PenIcon = Icon(<path d="M4 20l3-1 11-11-2-2L5 17l-1 3Zm12-12 2 2"/>)
export const KeyIcon = Icon(<g><circle cx="8" cy="14" r="3.5"/><path d="m11 12 8.5-8.5M15.5 7l2 2M17 5.5l2 2"/></g>)
export const WifiIcon = Icon(<path d="M2 9a16 16 0 0 1 20 0M5 12.5a11 11 0 0 1 14 0M8 16a6 6 0 0 1 8 0M12 19.5h.01"/>)
export const SparkIcon = Icon(<path d="M12 3v4m0 10v4M3 12h4m10 0h4M6.5 6.5l2.5 2.5m6 6 2.5 2.5m0-11-2.5 2.5m-6 6-2.5 2.5"/>)
export const TowelIcon = Icon(<path d="M4 3h16a0 0 0 0 1 0 0v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V3Zm4 6v12M8 21h8M16 9v12"/>)
export const BottleIcon = Icon(<path d="M9 2h6M8 2v3a4 4 0 0 0-2 3.5V20a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8.5A4 4 0 0 0 16 5V2"/>)
export const MoneyIcon = Icon(<g><rect x="2.5" y="7.5" width="19" height="9" rx="2"/><path d="M12 11a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm-6 .5h.01M18 11.5h.01"/></g>)
export const CalendarIcon = Icon(<g><rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></g>)
export const HomeIcon = Icon(<path d="m3.5 11 8.5-7.5L20.5 11v9.5a1 1 0 0 1-1 1H14v-6h-4v6H4.5a1 1 0 0 1-1-1V11Z"/>)
export const StarIcon = Icon(<path d="m12 3.5 2.6 5.4 5.9.85-4.25 4.1 1 5.85L12 16.95l-5.25 2.75 1-5.85L3.5 9.75l5.9-.85L12 3.5Z"/>)
export const LogoutIcon = Icon(<path d="M15 4.5h3.5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H15M10.5 8.5 14 12l-3.5 3.5M14 12H4"/>)
export const CleanIcon = Icon(<path d="M5 21h14a1 1 0 0 0 1-1v-6.5a3 3 0 0 0-3-3h-1.5V4.5a2 2 0 0 0-4 0v7H7a3 3 0 0 0-3 3V20a1 1 0 0 0 1 1ZM8 16h.01M12 16h.01M16 16h.01"/>)
export const ChatIcon = Icon(<path d="M4 5.5h16v10H9l-5 4v-14Z"/>)
export const BellIcon = Icon(<path d="M12 3a6.5 6.5 0 0 0-6.5 6.5V13l-2 3v1h17v-1l-2-3V9.5A6.5 6.5 0 0 0 12 3Zm-2 17.5a2 2 0 0 0 4 0"/>)
export const RefreshIcon = Icon(<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4"/>)
export const ChartIcon = Icon(<path d="M3.5 20.5h17M7 20.5v-7M12 20.5V6M17 20.5v-10"/>)
export const MenuIcon = Icon(<path d="M4 7h16M4 12h16M4 17h16"/>)
export const SearchIcon = Icon(<g><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></g>)
export const DownIcon = Icon(<path d="m6 9 6 6 6-6"/>)
export const PrinterIcon = Icon(<path d="M7 8V4.5h10V8M5.5 8h13a2 2 0 0 1 2 2v6h-3v3.5h-11V16h-3v-6a2 2 0 0 1 2-2Zm10.5 11.5h0M16.5 11h0"/>)
