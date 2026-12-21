'use client'
import React, { useState } from 'react'
import { AdminTopbar } from '../admin-shell'
import { ArrowRIcon } from '@/components/kiosk/icons'
import { BRAND_NAME, HOTEL_CONTACT_LINE, HOTEL_INSTAGRAM, PRODUCT_NAME, SUPPORT_EMAIL, SUPPORT_PHONE } from '@/lib/brand'

const FAQS = [
  {
    category: 'iCal & OTA Sync',
    items: [
      { q: 'How do I sync bookings from Airbnb?', a: 'Go to Properties → paste your Airbnb iCal URL → click "Sync iCal now". Bookings will be imported automatically. The URL can be found in Airbnb host dashboard → Listing → Availability → Export calendar.' },
      { q: 'Why does Airbnb not show guest names?', a: 'Airbnb hides guest personal data in iCal exports for privacy reasons. You need to open the Airbnb host app and manually copy the guest name into the booking in Admin → Bookings.' },
      { q: 'How often should I sync?', a: 'Manually press "Sync" at least once a day. After deploying to Vercel, you can enable auto-sync every 15 minutes via Cron jobs.' },
      { q: 'Can I sync Booking.com?', a: 'Yes! Go to Booking.com Extranet → Calendar → Export calendar → copy the URL. Then paste it in Admin → Properties → Booking.com iCal URL.' },
    ],
  },
  {
    category: 'Remote Check-in Form',
    items: [
      { q: 'How do I send a check-in form to a guest?', a: 'Open Admin → Bookings → select the booking → click "Generate check-in form link" → copy the URL and send it to the guest via Airbnb chat or LINE.' },
      { q: 'What does the guest fill in?', a: 'Number of guests, then for each guest: full name, nationality, date of birth, passport number, and a passport photo. The primary guest also fills phone/email and signs. TM-30 consent is required.' },
      { q: 'Where do passport photos go?', a: 'Photos are uploaded to a private Supabase Storage bucket. View them in Admin → Bookings → [booking] → Passport gallery. Use "Download all" to grab them for TM.30 submission.' },
      { q: 'How long is the form link valid?', a: 'The link is permanent — it stays active until the guest completes it. The status shows as "Completed" in Admin → Guest Experience once done.' },
    ],
  },
  {
    category: 'Bookings',
    items: [
      { q: 'How do I create a walk-in booking?', a: 'Go to Admin → Walk-in → fill in the 5-step form: dates, room, guest details, payment, and confirm.' },
      { q: 'How do I update a booking status?', a: 'Open Admin → Bookings → click the booking → use the status buttons at the top right (Mark checked in / Mark checked out / Cancel).' },
      { q: 'How do I set a door code?', a: 'Open Admin → Bookings → select the booking → find the "Door Code" field → enter the code → save. Share it with the guest on check-in day (1 day before).' },
    ],
  },
  {
    category: 'System',
    items: [
      { q: 'How do I deploy to the internet?', a: 'Push the code to GitHub, then connect the repo to Vercel. Add the 3 environment variables (SUPABASE_URL, ANON_KEY, SERVICE_ROLE_KEY) in Vercel project settings.' },
      { q: 'Is my data secure?', a: 'Yes. The Supabase service role key is only used in server-side API routes and is never exposed to the browser. Row Level Security is enabled on all tables, and passport photos are stored in a private bucket with signed URLs.' },
    ],
  },
]

const HOUSE_RULES = [
  {
    icon: '🕒',
    title: 'Check-in & Check-out',
    body: 'Check-in: 15:00 onwards · Check-out: 12:00 before noon. Need early check-in or late check-out? Just let us know in advance — we\'ll do our best to accommodate.',
  },
  {
    icon: '🔐',
    title: 'Smart Lock Entry',
    body: 'Your door code will be sent 1 day before check-in. Please keep your code private — do not share with anyone outside your booking. Lock the door every time you leave the house.',
  },
  {
    icon: '👥',
    title: 'Number of Guests',
    body: 'Maximum capacity: 8 guests · 4 bedrooms · 3 floors. Please register the actual number of guests when booking. No additional overnight visitors outside the booking. ⚠ Unregistered extra guests may incur additional charges.',
  },
  {
    icon: '🚭',
    title: 'No Smoking',
    body: 'Strictly no smoking inside the house — including e-cigarettes. Smoking is permitted outside the property only. ⚠ Smoke odor inside will incur a special cleaning fee.',
  },
  {
    icon: '🐾',
    title: 'No Pets',
    body: 'We\'re sorry, pets are not allowed on the property. This is to ensure cleanliness for all future guests.',
  },
  {
    icon: '🎉',
    title: 'Noise & Parties',
    body: 'Quiet hours after 10:00 PM — please respect our neighbors. No large parties or events inside the house. Normal family gatherings & dining are welcome.',
  },
  {
    icon: '🏠',
    title: 'Care for the Home',
    body: 'Please treat the home as you would your own. Bag trash & place at the front of the house before check-out. Turn off AC & lights when leaving. Report any accidental damage — we appreciate honesty.',
  },
  {
    icon: '🅿',
    title: 'Parking',
    body: 'Each Hat Yai stay includes one reserved space about 200 m from the house; its key is inside the house, behind the refrigerator, on a Naruto keychain. Extra cars are THB 300 per car per night and are booked on the check-in form, which also collects the registration numbers and the transfer slip. Guests are asked to lock the parking gate every time.',
  },
  {
    icon: '📸',
    title: 'Photography',
    body: 'Feel free to take photos around the house. Tag us on Instagram — we\'d love to see your stay!',
  },
]

type Tab = 'faq' | 'rules'

export default function HelpPage() {
  const [tab, setTab] = useState<Tab>('faq')
  const [open, setOpen] = useState<string | null>(null)

  return (
    <>
      <AdminTopbar title="Help & docs" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Help & docs</h1>
            <div className="sub">Frequently asked questions and house rules reference</div>
          </div>

          <div className="admin-segmented" style={{ alignSelf: 'flex-start' }}>
            <button className={tab === 'faq' ? 'active' : ''} aria-pressed={tab === 'faq'} onClick={() => setTab('faq')}>FAQ</button>
            <button className={tab === 'rules' ? 'active' : ''} aria-pressed={tab === 'rules'} onClick={() => setTab('rules')}>House rules</button>
          </div>
        </div>

        <div style={{ maxWidth: 760 }}>
          {tab === 'faq' && (
            <>
              {FAQS.map(section => (
                <div key={section.category} style={{ marginBottom: 28 }}>
                  <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', letterSpacing: '.1em', textTransform: 'uppercase', marginBottom: 10 }}>
                    {section.category}
                  </div>
                  <div className="admin-card" style={{ overflow: 'hidden', padding: 0 }}>
                    {section.items.map((item, i) => {
                      const key = `${section.category}-${i}`
                      const isOpen = open === key
                      return (
                        <div key={key} style={{ borderBottom: i < section.items.length - 1 ? '1px solid var(--mt-line)' : 'none' }}>
                          <button
                            onClick={() => setOpen(isOpen ? null : key)}
                            style={{
                              width: '100%', textAlign: 'left', padding: '14px 18px',
                              background: 'none', border: 'none', cursor: 'pointer',
                              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                              fontSize: 'var(--fs-small)', fontWeight: 600, color: 'var(--mt-ink)',
                            }}>
                            {item.q}
                            <span style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .2s', flexShrink: 0 }}>
                              <ArrowRIcon size={14} style={{ color: 'var(--mt-muted)' }} />
                            </span>
                          </button>
                          {isOpen && (
                            <div style={{ padding: '0 18px 16px', fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.7 }}>
                              {item.a}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}

              <div className="admin-card" style={{ padding: '20px 24px', display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ fontSize: 28 }}>💬</div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)' }}>Need more help?</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 2 }}>
                    Contact {PRODUCT_NAME} support at <strong>{SUPPORT_PHONE}</strong> or <strong>{SUPPORT_EMAIL}</strong>.
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'rules' && (
            <>
              <div className="admin-card" style={{ padding: '24px 24px 18px', textAlign: 'center', marginBottom: 20 }}>
                <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', color: 'var(--mt-terracotta)', letterSpacing: '.06em', fontWeight: 400 }}>
                  HOUSE RULES
                </div>
                <div style={{ fontSize: 'var(--fs-body)', color: 'var(--mt-muted)', fontStyle: 'italic', marginTop: 4 }}>
                  Welcome to your home in Hat Yai
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 12, lineHeight: 1.6 }}>
                  These rules are shown to every guest in the check-in form.<br />
                  Reference for staff & owner.
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
                {HOUSE_RULES.map(r => (
                  <div key={r.title} className="admin-card" style={{ padding: 18, display: 'flex', gap: 14 }}>
                    <div style={{ fontSize: 'var(--fs-display-md)', lineHeight: 1, flexShrink: 0 }}>{r.icon}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-terracotta)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>
                        {r.title}
                      </div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-ink)', lineHeight: 1.55 }}>
                        {r.body}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="admin-card" style={{ padding: '20px 24px', marginTop: 20 }}>
                <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-terracotta)', textAlign: 'center', marginBottom: 6 }}>
                  💬 NEED ANYTHING? WE&apos;RE HERE 24/7
                </div>
                <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', textAlign: 'center', lineHeight: 1.7 }}>
                  {HOTEL_CONTACT_LINE}{HOTEL_INSTAGRAM && <><br />Instagram <strong>{HOTEL_INSTAGRAM}</strong></>}
                </div>
              </div>

              <div style={{ marginTop: 16, textAlign: 'center', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontStyle: 'italic' }}>
                Where every stay feels like home.
              </div>
            </>
          )}
        </div>
      </div>
    </>
  )
}
