// Line icons for the guest pages — drawn, where these pages used to have emoji.
//
// An emoji is drawn by the phone, not by us: the same 🔐 is a gold padlock on an
// iPhone, a grey one on Samsung and a black square on an old Android, and none
// of them is in the house's terracotta. These are one stroke weight on a 24
// grid, in currentColor, so each takes the colour of the text it sits in.
//
// Sized in em by default, so an icon dropped into a sentence is as tall as the
// sentence; pass a number for a fixed size. Separate from components/kiosk/icons
// on purpose: those take no `style`, and the guest pages place theirs inline.
import React from 'react'

export type LineIconProps = { size?: number | string; stroke?: number; style?: React.CSSProperties }

function make(name: string, d: React.ReactNode) {
  function LineIcon({ size = '1.15em', stroke = 1.7, style }: LineIconProps) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden
        style={{ display: 'inline-block', verticalAlign: '-0.2em', flexShrink: 0, ...style }}>
        {d}
      </svg>
    )
  }
  LineIcon.displayName = name
  return LineIcon
}

/** Dots drawn as zero-length round-capped strokes need a heavier pen to show. */
const dots = (d: string) => <path d={d} strokeWidth={2.6} />

export const CheckIcon = make('CheckIcon', <path d="m5 12.5 4.5 4.5L19 7.5" />)
export const CheckCircleIcon = make('CheckCircleIcon', <><circle cx="12" cy="12" r="9" /><path d="m8 12.3 2.8 2.8 5.4-5.6" /></>)
export const PlusIcon = make('PlusIcon', <path d="M12 5v14M5 12h14" />)
export const AlertIcon = make('AlertIcon', <><path d="M10.3 4.2 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" /><path d="M12 9.5v4" />{dots('M12 16.8h.01')}</>)
export const InfoIcon = make('InfoIcon', <><circle cx="12" cy="12" r="9" /><path d="M12 11v5" />{dots('M12 7.8h.01')}</>)
export const SparkleIcon = make('SparkleIcon', <><path d="M11 3.5c.6 4 2.5 5.9 6.5 6.5-4 .6-5.9 2.5-6.5 6.5-.6-4-2.5-5.9-6.5-6.5 4-.6 5.9-2.5 6.5-6.5Z" /><path d="M18.5 15.5v4.5M16.25 17.75h4.5" /></>)
export const CameraIcon = make('CameraIcon', <><path d="M4 7.5h3l1.6-2.5h6.8L17 7.5h3a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13.3" r="3.6" /></>)
export const PaperclipIcon = make('PaperclipIcon', <path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />)
export const FamilyIcon = make('FamilyIcon', <><circle cx="8.5" cy="6" r="2.6" /><path d="M4 20.5V15a4.5 4.5 0 0 1 9 0v5.5" /><circle cx="17" cy="11" r="2" /><path d="M14 20.5v-2.7a3 3 0 0 1 6 0v2.7" /></>)
export const UsersIcon = make('UsersIcon', <><circle cx="9" cy="8" r="3.2" /><path d="M3 20a6 6 0 0 1 12 0" /><path d="M16 5.1a3 3 0 0 1 0 5.8M17.5 14.3A5.6 5.6 0 0 1 21 19.6" /></>)
export const CarIcon = make('CarIcon', <><path d="M5.5 11 7.3 6.8a2 2 0 0 1 1.8-1.3h5.8a2 2 0 0 1 1.8 1.3l1.8 4.2" /><rect x="3" y="11" width="18" height="6" rx="2" /><path d="M6.5 17v2.5M17.5 17v2.5M6.5 14h1.5M16 14h1.5" /></>)
export const ParkingIcon = make('ParkingIcon', <><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" /><path d="M10 16.5v-9h3a2.75 2.75 0 0 1 0 5.5h-3" /></>)
export const ClockIcon = make('ClockIcon', <><circle cx="12" cy="12" r="9" /><path d="M12 7.5V12l3 2" /></>)
export const KeypadIcon = make('KeypadIcon', <><rect x="5.5" y="2.5" width="13" height="19" rx="2.5" />{dots('M9 7h.01M12 7h.01M15 7h.01M9 10.5h.01M12 10.5h.01M15 10.5h.01M9 14h.01M12 14h.01M15 14h.01M12 17.5h.01')}</>)
export const LockIcon = make('LockIcon', <><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5v-3a4 4 0 0 1 8 0v3M12 14.5V17" /></>)
export const KeyIcon = make('KeyIcon', <><circle cx="8" cy="15" r="4" /><path d="m10.8 12.2 8.7-8.7M16.5 6.5 19 9M14.3 8.7l2 2" /></>)
export const NoSmokingIcon = make('NoSmokingIcon', <><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /><path d="M6.5 12.5h5M15.5 12.5h2v2.5h-6.5M17.5 9.5c0-1 .6-1.5 1-2" /></>)
export const PawIcon = make('PawIcon', <><circle cx="6.5" cy="10.5" r="1.7" /><circle cx="10" cy="6.5" r="1.7" /><circle cx="14" cy="6.5" r="1.7" /><circle cx="17.5" cy="10.5" r="1.7" /><path d="M12 11.5c-2.3 0-5 3.2-5 5.6 0 1.6 1.2 2.4 2.6 2.4 1 0 1.6-.5 2.4-.5s1.4.5 2.4.5c1.4 0 2.6-.8 2.6-2.4 0-2.4-2.7-5.6-5-5.6Z" /></>)
export const VolumeIcon = make('VolumeIcon', <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4Z" /><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" /></>)
export const HomeIcon = make('HomeIcon', <><path d="m3.5 11 8.5-7.5 8.5 7.5" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5.5h4V20" /></>)
export const ChatIcon = make('ChatIcon', <path d="M20 11.5a8 8 0 0 1-11.7 7.1L4 19.8l1.2-4A8 8 0 1 1 20 11.5Z" />)
export const SirenIcon = make('SirenIcon', <><path d="M6.5 18v-5.5a5.5 5.5 0 0 1 11 0V18" /><path d="M4.5 18h15v2.5h-15Z" /><path d="M12 2.5v2M4.5 5.5 6 7M19.5 5.5 18 7M10 13a2 2 0 0 1 2-2" /></>)
export const PhoneIcon = make('PhoneIcon', <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M11 18.5h2" /></>)
export const SmileIcon = make('SmileIcon', <><circle cx="12" cy="12" r="9" /><path d="M8.5 14.2a4.5 4.5 0 0 0 7 0" />{dots('M9 9.8h.01M15 9.8h.01')}</>)
export const HeartIcon = make('HeartIcon', <path d="M12 20s-7.5-4.6-7.5-10.1A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" />)
export const DoorIcon = make('DoorIcon', <><path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3.5 21h17" /><path d="M14.5 12h1.2" /></>)
export const GateIcon = make('GateIcon', <path d="M4 21V7.5l1.75-2.5L7.5 7.5V21M10.25 21V7.5L12 5l1.75 2.5V21M16.5 21V7.5L18.25 5 20 7.5V21M2.5 11h19M2.5 17h19" />)
export const BulbIcon = make('BulbIcon', <><path d="M9.5 18h5M10.5 21h3" /><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2v.5h5V16c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3Z" /></>)
export const WifiIcon = make('WifiIcon', <><path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0" />{dots('M12 19.5h.01')}</>)
export const TvIcon = make('TvIcon', <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="m8.5 2.5 3.5 3.5 3.5-3.5M8.5 21h7" /></>)
export const ShirtIcon = make('ShirtIcon', <path d="M8.5 3.5 4 6l-1.5 4.5 3 1v9h13v-9l3-1L20 6l-4.5-2.5a3.5 3.5 0 0 1-7 0Z" />)
export const WasherIcon = make('WasherIcon', <><rect x="4" y="2.5" width="16" height="19" rx="2" /><path d="M4 7h16" /><circle cx="12" cy="14" r="4.5" />{dots('M7 4.8h.01M9.5 4.8h.01')}</>)
export const TrashIcon = make('TrashIcon', <path d="M4 6.5h16M9.5 6.5V4h5v2.5M6 6.5l1 14h10l1-14M10 10.5V17M14 10.5V17" />)
export const ChecklistIcon = make('ChecklistIcon', <><rect x="5" y="3.5" width="14" height="18" rx="2" /><path d="M9.5 3.5v1.5h5V3.5M8.5 10.5 10 12l2.5-2.5M14.5 11H16M8.5 16l1.5 1.5L12.5 15M14.5 16.5H16" /></>)
export const PinIcon = make('PinIcon', <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></>)

/** A ring that turns — for "uploading…", where an hourglass emoji used to sit still. */
export function SpinnerIcon({ size = '1.15em', stroke = 2, style }: LineIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" aria-hidden
      style={{ display: 'inline-block', verticalAlign: '-0.2em', flexShrink: 0, ...style }}>
      <circle cx="12" cy="12" r="8.5" opacity={0.25} />
      <path d="M20.5 12A8.5 8.5 0 0 0 12 3.5">
        <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.9s" repeatCount="indefinite" />
      </path>
    </svg>
  )
}
