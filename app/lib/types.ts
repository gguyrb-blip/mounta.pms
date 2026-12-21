export type RoomType = 'mixed_dorm' | 'female_dorm' | 'male_dorm' | 'private_twin' | 'private_queen'
export type PropertyType = 'hostel' | 'house'
export type BedStatus = 'available' | 'occupied' | 'maintenance'
export type BookingStatus = 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show'
export type PaymentStatus = 'pending' | 'paid' | 'partial' | 'refunded'
export type BookingSource = 'direct' | 'airbnb' | 'booking_com' | 'agoda' | 'line_oa' | 'walk_in'

export interface Property {
  id: string
  name: string
  slug: string
  address: string | null
  phone: string | null
  wifi_name: string
  wifi_password?: string | null
  property_type: PropertyType
  description: string | null
  airbnb_ical_url: string | null
  booking_com_ical_url: string | null
  agoda_ical_url: string | null
  ical_last_sync_at: string | null
  base_price_per_night: number | null
}

export interface Room {
  id: string
  property_id: string
  room_number: string
  floor: number
  type: RoomType
  capacity: number
  price_per_night: number
}

export interface Bed {
  id: string
  room_id: string
  bed_code: string
  position: 'upper' | 'lower' | 'single'
  status: BedStatus
}

export interface Guest {
  id: string
  full_name: string
  nationality: string | null
  date_of_birth: string | null
  passport_number: string | null
  phone: string | null
  email: string | null
  tm30_consent: boolean
}

export interface Booking {
  id: string
  booking_ref: string
  property_id: string
  guest_id: string
  room_id: string | null
  bed_id: string | null
  check_in_date: string
  check_out_date: string
  nights: number
  room_type: RoomType | null
  total_amount: number
  paid_amount: number
  payment_status: PaymentStatus
  booking_source: BookingSource
  status: BookingStatus
  digital_signature: string | null
  rules_accepted_at: string | null
  actual_check_in_at: string | null
  ical_uid: string | null
  checkin_form_token: string | null
  checkin_form_sent_at: string | null
  checkin_form_completed_at: string | null
  num_guests: number
  door_code: string | null
  ota_guest_name: string | null
  internal_notes: string | null
  // joined
  guests?: Guest
  rooms?: Room & { beds?: Bed[] }
  properties?: Property
}

export interface Locker {
  id: string
  property_id: string
  locker_number: string
  floor: number | null
  location: string | null
  current_code: string | null
  code_valid_until: string | null
  status: 'available' | 'assigned' | 'maintenance'
  booking_id: string | null
}

// ── Check-in flow state ───────────────────────────────────────────────
export interface CheckInState {
  bookingRef: string
  booking: Booking | null
  signatureData: string | null      // base64 PNG from canvas
  lockerAssigned: Locker | null
}

// ── Walk-in flow state ────────────────────────────────────────────────
export interface WalkInState {
  nights: number
  checkInDate: string
  checkOutDate: string
  selectedRoomId: string | null
  selectedRoomType: RoomType | null
  selectedBedId: string | null
  selectedBedCode: string | null
  guestName: string
  guestNationality: string
  guestDob: string
  guestPhone: string
  guestEmail: string
  passportNumber: string
  tm30Consent: boolean
  paymentMethod: 'promptpay' | 'card' | 'cash' | null
  paymentRef: string | null
  totalAmount: number
  signatureData: string | null
  lockerAssigned: Locker | null
}
