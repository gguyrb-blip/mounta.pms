'use client'
import React, { useEffect, useState, createContext, useContext } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  HomeIcon, BedIcon, UserIcon, CalendarIcon, WalkIcon,
  CleanIcon, MoneyIcon, GlobeIcon, SparkIcon, MenuIcon, ChartIcon,
  HelpIcon, LogoutIcon, DownIcon, ChatIcon,
} from '@/components/kiosk/icons'
import type { PermissionKey, StaffSession } from '@/lib/auth-types'
import { can, permissionForPath } from '@/lib/permissions'
import PendingCheckoutAlert from '@/components/pending-checkout-alert'
import './admin.css'
import './admin-v2.css'
import { AdminSearch } from '@/components/admin-search'
import { PushSetupSheet } from '@/components/push-setup'
import { useChatPing } from '@/lib/use-chat-ping'
import { BRAND_NAME, BRAND_PREFIX, BRAND_WORD_RE } from '@/lib/brand'

interface PropertyLite {
  id: string
  name: string
  slug: string
  property_type: 'hostel' | 'house'
}

interface PropertyContextValue {
  properties: PropertyLite[]
  activeId: string | null
  activeProperty: PropertyLite | null
  setActiveId: (id: string | null) => void
  me: StaffSession | null
  openMobileNav: () => void
  ui: AdminUi
  setUi: (ui: AdminUi) => void
  /** Guest chat lines nobody on the desk has opened yet (this property). */
  chatUnread: number
  refreshChatUnread: () => void
}

/**
 * Which look the admin wears. v2 is the redesign, kept switchable per browser
 * until the owner calls it ready — see admin-v2.css for what it changes.
 */
type AdminUi = 'v1' | 'v2'
const UI_KEY = 'mt_admin_ui'

const PropertyContext = createContext<PropertyContextValue>({
  properties: [],
  activeId: null,
  activeProperty: null,
  setActiveId: () => {},
  me: null,
  openMobileNav: () => {},
  ui: 'v2',
  setUi: () => {},
  chatUnread: 0,
  refreshChatUnread: () => {},
})

export const useAdminProperty = () => useContext(PropertyContext)
export const useCurrentStaff = () => useContext(PropertyContext).me

type NavItem = {
  href: string
  icon: React.ComponentType<{ size?: number; color?: string }>
  label: string
  perm: PermissionKey
  pro?: boolean
}

const NAV_MAIN: NavItem[] = [
  { href: '/admin',             icon: HomeIcon,     label: 'Overview',     perm: 'dashboard' },
  { href: '/admin/room-board',  icon: BedIcon,      label: 'Room board',   perm: 'bookings' },
  // Hidden from sidebar (whole-house rental — pages still reachable by URL):
  { href: '/admin/rooms',       icon: BedIcon,      label: 'Rooms', perm: 'rooms' },
  { href: '/admin/guests',      icon: UserIcon,     label: 'Guests',       perm: 'guests' },
  { href: '/admin/bookings',    icon: CalendarIcon, label: 'Bookings',     perm: 'bookings' },
  // Beside Bookings, because that is what a voucher becomes — and because the
  // unredeemed ones are a promise of future bookings nobody else is tracking.
  { href: '/admin/vouchers',    icon: MoneyIcon,    label: 'Vouchers',     perm: 'bookings' },
  // Next to Vouchers, because that is what the campaign email is selling, and
  // the only number worth judging a send by is how many vouchers it moved.
  { href: '/admin/marketing',   icon: SparkIcon,    label: 'Marketing',    perm: 'bookings' },
  { href: '/admin/chat',        icon: ChatIcon,     label: 'Chat',         perm: 'bookings' },
  { href: '/admin/night-audit', icon: MoneyIcon,    label: 'Night audit', perm: 'night_audit' },
  { href: '/admin/rates',       icon: CalendarIcon, label: 'Calendar',     perm: 'rates' },
  // Hidden — rare for an online-booked destination house (create via Bookings):
  // { href: '/admin/walkins',  icon: WalkIcon,     label: 'Walk-ins',     perm: 'walkins' },
  // Hidden — Reports covers all of Finance and more:
  // { href: '/admin/revenue',  icon: MoneyIcon,    label: 'Finance',      perm: 'revenue' },
  { href: '/admin/channels',    icon: GlobeIcon,    label: 'OTA channels', perm: 'channels' },
  { href: '/admin/agents',      icon: UserIcon,     label: 'Travel agents',perm: 'agents' },
  { href: '/admin/tm30',        icon: GlobeIcon,    label: 'TM30', perm: 'tm30' },
]

/**
 * Housekeeping, as its own heading.
 *
 * The four screens were sitting loose in the main list between Calendar and
 * OTA channels, which read as four unrelated pages rather than one person's
 * job. They share a permission and a role: whoever runs the floor opens all
 * four and nobody else opens any of them.
 */
const NAV_HK: NavItem[] = [
  { href: '/admin/housekeeping',          icon: CleanIcon,    label: 'Housekeeping', perm: 'housekeeping' },
  { href: '/admin/housekeeping/calendar', icon: CalendarIcon, label: 'HK calendar',  perm: 'housekeeping' },
  { href: '/admin/housekeeping/laundry',  icon: CleanIcon,    label: 'Laundry',      perm: 'housekeeping' },
  { href: '/admin/housekeepers',          icon: UserIcon,     label: 'Housekeepers', perm: 'housekeeping' },
  { href: '/admin/lost-found',            icon: CleanIcon,    label: 'Lost & Found', perm: 'housekeeping' },
]

const NAV_INSIGHTS: NavItem[] = [
  // Back on the menu, and without the BETA badge: it reads the same figures as
  // Business Review below and a model analyses them, which is what the badge
  // was waiting for.
  { href: '/admin/ai-insights', icon: SparkIcon, label: 'AI insights', perm: 'ai_insights' },
  { href: '/admin/insights/business-review', icon: ChartIcon, label: 'Business review', perm: 'reports' },
  { href: '/admin/insights/manager-report',  icon: ChartIcon, label: 'Manager report',  perm: 'reports' },
  { href: '/admin/reports',     icon: MoneyIcon, label: 'Reports',          perm: 'reports' },
  { href: '/admin/accounting',  icon: MoneyIcon, label: 'Accounting',  perm: 'accounting' },
  { href: '/admin/tax-invoices', icon: MoneyIcon, label: 'Tax invoices', perm: 'tax_invoices' },
]

const NAV_ADMIN: NavItem[] = [
  { href: '/admin/staff',        icon: UserIcon, label: 'Staff & access',  perm: 'staff' },
  { href: '/admin/activity-log', icon: HelpIcon, label: 'Log',    perm: 'activity_log' },
]

/**
 * The phone's bottom bar — the five places a phone actually goes.
 *
 * Not the top five of the sidebar: that list is ordered by subject, and a thumb
 * is ordered by frequency. Overview is the morning glance, Room board is worked
 * all day (check-in, check-out and the cashier all live on it), Bookings is the
 * lookup, Chat is guests waiting on an answer — and everything else is one
 * tap away rather than five tabs deep.
 *
 * Labels are short on purpose: at 375px a five-column bar gives each tab ~72px,
 * and "Housekeeping" wraps to three lines while "Clean" does not.
 */
const NAV_TABS: (NavItem & { short: string })[] = [
  { href: '/admin',             icon: HomeIcon,     label: 'Overview',     short: 'Today',    perm: 'dashboard' },
  { href: '/admin/room-board',  icon: BedIcon,      label: 'Room board',   short: 'Board',    perm: 'bookings' },
  { href: '/admin/bookings',    icon: CalendarIcon, label: 'Bookings',     short: 'Bookings', perm: 'bookings' },
  // Chat took Clean's place (owner, 27 Oct 2026): guests writing in want an
  // answer from whoever holds the phone, and Housekeeping is one tap away in
  // More. The tab carries the unread count.
  { href: '/admin/chat',        icon: ChatIcon,     label: 'Chat',         short: 'Chat',     perm: 'bookings' },
]

const NAV_FOOTER: NavItem[] = [
  { href: '/admin/guide',    icon: HelpIcon,    label: 'Guide',       perm: 'help' },
  { href: '/admin/help',     icon: HelpIcon,    label: 'Help & docs', perm: 'help' },
  { href: '/admin/settings', icon: LogoutIcon,  label: 'Settings',    perm: 'settings' },
]

function initials(name: string) {
  const parts = name.replace(BRAND_PREFIX, '').replace('Stay ', '').split(/[\s-]+/).filter(Boolean)
  return (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')
}

function canSee(item: NavItem, me: StaffSession | null): boolean {
  return can(me, item.perm)
}

/**
 * Shown in place of the page when the signed-in staff member lacks its
 * permission.
 *
 * Deliberately blunt about WHICH permission: the person who has to fix this is
 * the owner, reading it over someone's shoulder, and "ask your administrator"
 * sends them hunting through sixteen checkboxes for the right one.
 */
function NoAccess({ perm }: { perm: PermissionKey }) {
  return (
    <div style={{ padding: '48px 24px', maxWidth: 460, margin: '0 auto', textAlign: 'center' }}>
      <div style={{ fontSize: 34, marginBottom: 10 }}>🔒</div>
      <h1 style={{ fontSize: 'var(--fs-heading)', margin: '0 0 8px' }}>ไม่มีสิทธิ์เข้าถึงหน้านี้</h1>
      <p style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.7, margin: 0 }}>
        บัญชีของคุณไม่ได้เปิดสิทธิ์ <code style={{ fontFamily: 'var(--ff-mono)' }}>{perm}</code> ไว้
        <br />
        ติดต่อเจ้าของกิจการเพื่อเปิดสิทธิ์ใน Staff &amp; access
      </p>
      <Link href="/admin" style={{ display: 'inline-block', marginTop: 18, fontSize: 'var(--fs-small)', color: 'var(--mt-terracotta)' }}>
        ← กลับหน้า Overview
      </Link>
    </div>
  )
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [properties, setProperties] = useState<PropertyLite[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [propMenuOpen, setPropMenuOpen] = useState(false)
  const [me, setMe] = useState<StaffSession | null>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [ui, setUiState] = useState<AdminUi>('v2')

  // Read after mount (the server render cannot know). ?ui=v2 / ?ui=v1 in any
  // admin URL sets it too, so the new look can be handed over as a link.
  useEffect(() => {
    let v: string | null = null
    try {
      v = new URLSearchParams(window.location.search).get('ui')
      if (v === 'v1' || v === 'v2') localStorage.setItem(UI_KEY, v)
      else v = localStorage.getItem(UI_KEY)
    } catch { /* storage blocked — stay on v2 */ }
    if (v === 'v1') setUiState('v1')
  }, [])

  // On <html>, not the shell, so portalled modals get the v2 tokens too.
  // Removed on the way out, so /stay and /kiosk never inherit it.
  useEffect(() => {
    const root = document.documentElement
    if (ui === 'v2') root.dataset.adminUi = 'v2'
    else delete root.dataset.adminUi
    return () => { delete root.dataset.adminUi }
  }, [ui])

  function setUi(v: AdminUi) {
    setUiState(v)
    try { localStorage.setItem(UI_KEY, v) } catch { /* not remembered */ }
  }

  // Close the mobile drawer whenever the route changes
  useEffect(() => { setMobileNavOpen(false) }, [pathname])

  useEffect(() => {
    fetch('/api/admin/me')
      .then(r => r.json())
      .then(d => setMe(d.staff ?? null))
      .catch(() => {})

    fetch('/api/admin/properties')
      .then(r => r.json())
      .then(({ properties: data }) => {
        if (data?.length) {
          setProperties(data)
          const stored = typeof window !== 'undefined' ? localStorage.getItem('admin_active_property') : null
          const found = data.find((p: PropertyLite) => p.id === stored)
          setActiveId(found ? found.id : data[0].id)
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (activeId) localStorage.setItem('admin_active_property', activeId)
  }, [activeId])

  const activeProperty = properties.find(p => p.id === activeId) ?? null
  const pagePerm = permissionForPath(pathname)

  // Unread guest chat, for the badge beside "Chat". Read once when the admin
  // opens and again only when the server pings that a guest wrote (or the tab
  // comes back) — never on a timer, which is what the bell did.
  const [chatUnread, setChatUnread] = useState(0)
  const [chatChannel, setChatChannel] = useState<string | null>(null)
  // Every property, not the one in the top bar (see /api/admin/chat).
  const refreshChatUnread = React.useCallback(() => {
    fetch('/api/admin/chat?count=1')
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d) { setChatUnread(d.unread ?? 0); if (d.channel) setChatChannel(d.channel) } })
      .catch(() => null)
  }, [])
  useEffect(() => { refreshChatUnread() }, [refreshChatUnread])
  useChatPing(chatChannel, refreshChatUnread, 120_000)

  useEffect(() => {
    const all = [...NAV_MAIN, ...NAV_HK, ...NAV_INSIGHTS, ...NAV_ADMIN, ...NAV_FOOTER]
    // Longest match wins, so /admin/housekeeping/laundry is "Laundry" and not
    // "Housekeeping", and /admin itself does not claim every child page.
    let label = '', best = 0
    for (const item of all) {
      const hit = item.href === '/admin' ? pathname === '/admin' : pathname.startsWith(item.href)
      if (hit && item.href.length > best) { label = item.label; best = item.href.length }
    }
    document.title = label ? `${label} · ${BRAND_NAME}` : 'Mounta PMS'
  }, [pathname])

  function isActive(href: string) {
    if (href === '/admin') return pathname === '/admin'
    return pathname.startsWith(href)
  }

  const propBadge = activeProperty ? initials(activeProperty.name).toUpperCase() : 'SS'
  const propMeta = properties.length > 1
    ? `${properties.length} properties`
    : (activeProperty?.property_type === 'house' ? '4BR · 1 site' : 'Hostel · 1 site')

  const renderItem = (item: NavItem) => {
    if (!canSee(item, me)) return null
    const Ico = item.icon
    const active = isActive(item.href)
    return (
      <Link key={item.href} href={item.href} className={`admin-nav-item ${active ? 'active' : ''}`}>
        <Ico size={16} color={active ? 'var(--mt-ink)' : 'var(--mt-muted)'} />
        <span className="label">{item.label}</span>
        {item.pro && <span className="pro">BETA</span>}
        {item.href === '/admin/chat' && chatUnread > 0 && (
          <span className="admin-nav-count" aria-label={`${chatUnread} unread`}>{chatUnread}</span>
        )}
      </Link>
    )
  }

  const mainItems     = NAV_MAIN.map(renderItem).filter(Boolean)
  const hkItems       = NAV_HK.map(renderItem).filter(Boolean)
  const insightItems  = NAV_INSIGHTS.map(renderItem).filter(Boolean)
  const adminItems    = NAV_ADMIN.map(renderItem).filter(Boolean)
  const footerItems   = NAV_FOOTER.map(renderItem).filter(Boolean)

  return (
    <PropertyContext.Provider value={{ properties, activeId, activeProperty, setActiveId, me, openMobileNav: () => setMobileNavOpen(true), ui, setUi, chatUnread, refreshChatUnread }}>
      <div className={`admin-shell ${mobileNavOpen ? 'nav-open' : ''}`}>
        {/* Mobile drawer backdrop */}
        <div className="admin-nav-backdrop" onClick={() => setMobileNavOpen(false)} />
        <aside className="admin-sidebar">
          <div className="admin-sidebar-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/logo.png" alt={BRAND_NAME} style={{ height: 22, width: 'auto', display: 'block' }} />
            <div className="tagline">Cloud PMS · admin</div>
          </div>

          <div style={{ position: 'relative' }}>
            <div className="admin-prop-card" style={{ cursor: properties.length > 1 ? 'pointer' : 'default' }}
              onClick={() => properties.length > 1 && setPropMenuOpen(o => !o)}>
              <div className="badge">{propBadge}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="name">{activeProperty?.name.replace(BRAND_PREFIX, '').split(' - ')[0] ?? 'No property'}</div>
                <div className="meta">{propMeta}</div>
              </div>
              <span style={{ transition: 'transform .15s', transform: propMenuOpen ? 'rotate(180deg)' : 'none', display: 'inline-flex' }}>
                <DownIcon size={14} color="var(--mt-muted)" />
              </span>
            </div>

            {propMenuOpen && (
              <>
                <div onClick={() => setPropMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 6, background: 'var(--mt-card)', border: '1px solid var(--mt-line)', borderRadius: 12, boxShadow: '0 10px 28px rgba(0,0,0,.14)', zIndex: 50, overflow: 'hidden' }}>
                  {properties.map(p => {
                    const on = p.id === activeId
                    return (
                      <button key={p.id} onClick={() => { setActiveId(p.id); setPropMenuOpen(false) }}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '10px 12px', border: 'none', borderBottom: '1px solid var(--mt-line)', background: on ? 'var(--mt-bg-2)' : 'transparent', cursor: 'pointer', textAlign: 'left' }}>
                        <div className="badge" style={{ width: 30, height: 30, fontSize: 11, flexShrink: 0 }}>{initials(p.name).toUpperCase()}</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600, color: 'var(--mt-ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name.replace(BRAND_PREFIX, '').split(' - ')[0]}</div>
                          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{p.property_type === 'house' ? '4BR · House' : 'Hostel'}</div>
                        </div>
                        {on && <span style={{ color: 'var(--mt-terracotta)', fontSize: 14, fontWeight: 700 }}>✓</span>}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          <nav className="admin-nav">
            {mainItems}

            {hkItems.length > 0 && (
              <>
                <div className="admin-nav-divider" />
                <div className="admin-nav-group">HK Manager</div>
                {hkItems}
              </>
            )}

            {insightItems.length > 0 && (
              <>
                <div className="admin-nav-divider" />
                <div className="admin-nav-group">Insights</div>
                {insightItems}
              </>
            )}

            {adminItems.length > 0 && (
              <>
                <div className="admin-nav-divider" />
                <div className="admin-nav-group">Admin</div>
                {adminItems}
              </>
            )}

            <div style={{ flex: 1 }} />

            {footerItems}
          </nav>

          <div className="admin-sidebar-status">
            <div className="head"><span className="dot" />All systems normal</div>
            <div className="mono">KIOSK · {activeProperty?.property_type === 'hostel' ? '1 ONLINE' : 'PAUSED'}</div>
            <div className="mono">LOCKS · 14 ONLINE</div>
          </div>
        </aside>

        {/* One gate for every admin page.
            Permissions used to decide only which links to DRAW — the pages
            themselves rendered for anyone signed in, so a hidden menu item was
            still one typed URL away. Gating here covers every page at once,
            including the ones added later, instead of asking each to remember.
            The APIs check independently: this is the UI half, never the lock. */}
        <main className="admin-main">
          {me && !can(me, pagePerm) ? <NoAccess perm={pagePerm} /> : children}
        </main>

        {/* In the shell rather than on a page: a check-out left open is the
            desk's problem wherever the desk happens to be looking. */}
        <PendingCheckoutAlert />

        {/* Phone only. The sidebar is still the whole map — this is the
            shortcut, and "More" opens that same drawer rather than a second
            navigation with its own idea of what exists. */}
        <nav className="admin-tabbar" aria-label="Main">
          {NAV_TABS.filter(t => canSee(t, me)).map(t => {
            const Ico = t.icon
            const active = isActive(t.href)
            return (
              <Link key={t.href} href={t.href}
                className={`admin-tab ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}>
                <span style={{ position: 'relative', display: 'inline-flex' }}>
                  <Ico size={21} color={active ? 'var(--mt-terracotta)' : 'var(--mt-muted)'} />
                  {t.href === '/admin/chat' && chatUnread > 0 && (
                    <span className="admin-tab-badge" aria-label={`${chatUnread} unread`}>{chatUnread > 99 ? '99+' : chatUnread}</span>
                  )}
                </span>
                <span>{t.short}</span>
              </Link>
            )
          })}
          <button type="button" className={`admin-tab ${mobileNavOpen ? 'active' : ''}`}
            onClick={() => setMobileNavOpen(true)} aria-label="More">
            <MenuIcon size={21} color={mobileNavOpen ? 'var(--mt-terracotta)' : 'var(--mt-muted)'} />
            <span>More</span>
          </button>
        </nav>
      </div>
    </PropertyContext.Provider>
  )
}

// ── Topbar ────────────────────────────────────────────────────────────
/**
 * "SANN Stay Hatyai - 4BR House" → "SANN Hatyai".
 *
 * Keeps the brand and the place, drops everything both properties share —
 * Stay, Hostel, the room-count suffix — because the chip's whole job is to
 * separate the two, and the shared words do none of that work.
 */
function shortPropertyName(name: string): string {
  const core = String(name ?? '')
    .split(' - ')[0]
    .replace(BRAND_WORD_RE, '')
    .replace(/\b(Stay|Hostel|Hotel|House)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  return core ? `${BRAND_NAME} ${core}` : String(name ?? '')
}

export function AdminTopbar({ breadcrumb, title, right, search = true }: {
  breadcrumb?: { property?: string; current: string }
  title?: string
  right?: React.ReactNode
  search?: boolean
}) {
  const crumb = breadcrumb ?? { current: title ?? '' }
  const { me, openMobileNav, activeProperty, properties, ui, setUi } = useAdminProperty()
  const router = useRouter()
  const [menuOpen, setMenuOpen] = useState(false)
  const [pushOpen, setPushOpen] = useState(false)

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.push('/login')
    router.refresh()
  }

  const avatar = me ? me.full_name.split(' ').map(s => s[0]).filter(Boolean).join('').slice(0, 2).toUpperCase() : '?'

  return (
    <header className="admin-topbar">
      <button className="admin-burger" onClick={openMobileNav} aria-label="เมนู">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
      </button>
      {crumb.property && <span className="crumb">{crumb.property} /</span>}
      {/* title=, because on a phone this is ellipsised to fit beside the
          property chip — seven admin pages have no <h1> of their own, so
          this is the only place their name appears. */}
      <span className="crumb-current" title={crumb.current}>{crumb.current}</span>
      <div style={{ flex: 1 }} />
      {right}
      {/* Which building am I looking at?
          Read from context rather than from the page's breadcrumb, so it is on
          EVERY screen — a page that passes only a title still shows it. Two
          properties share one login, and every number on the page belongs to
          exactly one of them; a rate edited on the wrong one is a real cost.
          Colour-coded so it registers without being read. */}
      {activeProperty && properties.length > 1 && (
        <span className="admin-prop-chip" title={activeProperty.name}>
          <span className="dot" data-prop={activeProperty.property_type} />
          {shortPropertyName(activeProperty.name)}
        </span>
      )}
      {search && <AdminSearch propertyId={activeProperty?.id ?? null} />}
      {/* The bell was switched off on the owner's request (25 Oct 2026): its
          poll was most of the server CPU bill on the free hosting plan. To
          bring it back, render <AdminBell propertyId={activeProperty?.id ?? null} /> here. */}

      {/* User avatar with dropdown */}
      <div style={{ position: 'relative' }}>
        <div
          className="admin-avatar"
          onClick={() => setMenuOpen(o => !o)}
          style={{ cursor: 'pointer' }}
          title={me?.full_name}
        >
          {avatar}
        </div>
        {menuOpen && (
          <>
            <div onClick={() => setMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />
            <div style={{
              position: 'absolute',
              top: 'calc(100% + 6px)',
              right: 0,
              minWidth: 220,
              background: 'var(--mt-card)',
              border: '1px solid var(--mt-line)',
              borderRadius: 10,
              padding: 6,
              boxShadow: '0 4px 16px rgba(0,0,0,.06)',
              zIndex: 51,
            }}>
              <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--mt-line)', marginBottom: 4 }}>
                <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{me?.full_name}</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontFamily: 'var(--ff-mono)' }}>{me?.email}</div>
                <div style={{ marginTop: 4, fontSize: 'var(--fs-micro)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--mt-terracotta)' }}>
                  {me?.role}
                </div>
              </div>
              <button
                onClick={() => { setPushOpen(true); setMenuOpen(false) }}
                style={{
                  width: '100%', textAlign: 'left', padding: '9px 12px',
                  background: 'none', border: 'none', cursor: 'pointer',
                  borderRadius: 6, fontSize: 'var(--fs-small)', color: 'var(--mt-ink)',
                }}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--mt-bg-2)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                การแจ้งเตือนบนเครื่องนี้
              </button>
              <button
                onClick={() => { setUi(ui === 'v2' ? 'v1' : 'v2'); setMenuOpen(false) }}
                aria-pressed={ui === 'v2'}
                style={{
                  width: '100%', textAlign: 'left', padding: '9px 12px',
                  background: 'none', border: 'none', cursor: 'pointer',
                  borderRadius: 6, fontSize: 'var(--fs-small)', color: 'var(--mt-ink)',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                }}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--mt-bg-2)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                หน้าตาใหม่ (ทดลอง)
                <span aria-hidden style={{
                  width: 34, height: 20, borderRadius: 10, flexShrink: 0, position: 'relative',
                  background: ui === 'v2' ? 'var(--mt-terracotta)' : 'var(--mt-line)', transition: 'background .15s',
                }}>
                  <span style={{
                    position: 'absolute', top: 2, left: ui === 'v2' ? 16 : 2, width: 16, height: 16,
                    borderRadius: '50%', background: '#fff', transition: 'left .15s',
                  }} />
                </span>
              </button>
              <button
                onClick={logout}
                style={{
                  width: '100%', textAlign: 'left', padding: '9px 12px',
                  background: 'none', border: 'none', cursor: 'pointer',
                  borderRadius: 6, fontSize: 'var(--fs-small)', color: 'var(--mt-ink)',
                }}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--mt-bg-2)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                Sign out
              </button>
            </div>
          </>
        )}
      </div>
      {pushOpen && <PushSetupSheet api="/api/admin/push" onClose={() => setPushOpen(false)} />}
    </header>
  )
}

// ── Segmented control ─────────────────────────────────────────────────
export function Segmented<T extends string>({ value, onChange, items }: {
  value: T
  onChange?: (v: T) => void
  items: { v: T; l: string }[]
}) {
  return (
    <div className="admin-segmented">
      {items.map(it => (
        <button key={it.v} className={value === it.v ? 'active' : ''} aria-pressed={value === it.v} onClick={() => onChange?.(it.v)}>
          {it.l}
        </button>
      ))}
    </div>
  )
}

// ── Stat tile ─────────────────────────────────────────────────────────
export function Stat({ label, value, sub, tone, icon: Icon }: {
  label: string
  value: string | number
  sub?: string
  tone?: 'up' | 'down'
  icon: React.ComponentType<{ size?: number; color?: string }>
}) {
  return (
    <div className="admin-stat">
      <div className="row">
        <div className="label">{label}</div>
        <div className="icon"><Icon size={14} color="var(--mt-ink-2)" /></div>
      </div>
      <div className="value">{value}</div>
      {sub && <div className={`sub ${tone ?? ''}`}>{tone === 'up' && '▲ '}{tone === 'down' && '▼ '}{sub}</div>}
    </div>
  )
}

// ── Backward compat — keep PropertySwitcher exported for old pages ──
export function PropertySwitcher() {
  const { properties, activeId, setActiveId } = useAdminProperty()
  if (properties.length === 0) return null
  return (
    <div className="admin-property-switcher">
      {properties.map(p => (
        <button
          key={p.id}
          className={p.id === activeId ? 'active' : ''}
          onClick={() => setActiveId(p.id)}
        >
          {p.name.replace(BRAND_PREFIX, '').split(' - ')[0]}
        </button>
      ))}
    </div>
  )
}
