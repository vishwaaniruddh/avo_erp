import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import {
  Users,
  Shield,
  KeyRound,
  ShieldCheck,
  LogOut,
  Mail,
  Database,
  Building,
  MapPin,
  Globe,
  Compass,
  Truck,
  Contact,
  Briefcase,
  TrendingUp,
  ChevronDown,
  ChevronRight,
  Calculator,
  Layers,
  Award,
  FileCheck2,
  Crown,
  LayoutDashboard,
  Headphones,
  MapPinned,
  Hash,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react'
import { useAuthStore } from '@/store/authStore'

interface SidebarProps {
  isOpen?: boolean
  onClose?: () => void
  isCollapsed?: boolean
  onToggleCollapse?: () => void
}

type FlyoutKey = 'users' | 'masters' | 'sales'

interface FlyoutState {
  key: FlyoutKey
  top: number
  left: number
}

export function Sidebar({
  isOpen = false,
  onClose,
  isCollapsed = false,
  onToggleCollapse,
}: SidebarProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout, canAccessSuperadmin, canAccessSales } = useAuthStore()

  const hasSuperadmin = canAccessSuperadmin()
  const hasSales = canAccessSales()

  const isDashboardPath = location.pathname === '/dashboard'
  const isUsersPath = ['/users', '/roles', '/permissions', '/access-scope'].some((p) =>
    location.pathname.startsWith(p)
  )
  const isEmailPath = location.pathname.startsWith('/email')
  const isLocationPath =
    [
      '/masters/location',
      '/masters/cities',
      '/masters/states',
      '/masters/zones',
      '/masters/countries',
      '/masters/pincodes',
    ].some((p) => location.pathname.startsWith(p)) || location.pathname === '/masters'
  const isMastersPath = location.pathname.startsWith('/masters')
  const isSalesPath = location.pathname.startsWith('/sales')

  const [manualGroups, setManualGroups] = useState<{
    users?: boolean
    masters?: boolean
    location?: boolean
    sales?: boolean
  }>({})
  const [flyout, setFlyout] = useState<FlyoutState | null>(null)
  const flyoutRef = useRef<HTMLElement | null>(null)
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null)
  const asideRef = useRef<HTMLElement | null>(null)

  // Expanded accordion state on mobile or expanded desktop
  const isUsersOpen = manualGroups.users ?? (isUsersPath || (hasSuperadmin && !isEmailPath && !isMastersPath && !isSalesPath))
  const isMastersOpen = manualGroups.masters ?? isMastersPath
  const isLocationOpen = manualGroups.location ?? true
  const isSalesOpen = manualGroups.sales ?? isSalesPath

  // Close flyout on Escape or outside click and move focus into flyout for keyboard navigation
  useEffect(() => {
    if (!flyout) return
    flyoutRef.current?.focus({ preventScroll: true })
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFlyout(null)
        lastTriggerRef.current?.focus()
      }
    }
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        flyoutRef.current?.contains(target) ||
        asideRef.current?.contains(target)
      ) {
        return
      }
      setFlyout(null)
    }
    window.addEventListener('keydown', handleKey)
    window.addEventListener('mousedown', handleClickOutside)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('mousedown', handleClickOutside)
    }
  }, [flyout])

  const userSubItems = [
    { name: 'Users Directory', path: '/users', icon: Users },
    { name: 'Roles & Archetypes', path: '/roles', icon: Shield },
    { name: 'Permission Matrix', path: '/permissions', icon: KeyRound },
    { name: 'Data Access & Scope', path: '/access-scope', icon: MapPinned },
  ]

  const locationSubItems = [
    { name: 'City / District', path: '/masters/cities', icon: Building },
    { name: 'State', path: '/masters/states', icon: MapPin },
    { name: 'Zone', path: '/masters/zones', icon: Compass },
    { name: 'Country', path: '/masters/countries', icon: Globe },
    { name: 'Pincodes', path: '/masters/pincodes', icon: Hash },
  ]

  const mastersStandaloneItems = [
    { name: 'Couriers', path: '/masters/couriers', icon: Truck },
    { name: 'Customer', path: '/masters/customers', icon: Contact },
  ]

  const salesSubItems = [
    { name: 'Leads & Field Visits', path: '/sales/leads', icon: Users },
    { name: 'Quotation & Floor MSP', path: '/sales/quotes', icon: Calculator },
    { name: 'SI Multi-Bid Hit Rate', path: '/sales/clustering', icon: Layers },
    { name: 'Tender Register & BG', path: '/sales/tenders', icon: Award },
    { name: 'Order Milestones & Audit', path: '/sales/milestones', icon: FileCheck2 },
  ]

  const isDesktopCollapsed = isCollapsed && !isOpen

  const handleGroupTriggerClick = (
    key: FlyoutKey,
    e: React.MouseEvent<HTMLButtonElement>,
    fallbackAction: () => void
  ) => {
    if (isDesktopCollapsed && window.innerWidth >= 768) {
      lastTriggerRef.current = e.currentTarget
      const rect = e.currentTarget.getBoundingClientRect()
      const maxTop = Math.max(12, window.innerHeight - 320)
      setFlyout((prev) =>
        prev?.key === key
          ? null
          : {
              key,
              top: Math.min(rect.top, maxTop),
              left: rect.right + 8,
            }
      )
      return
    }
    fallbackAction()
  }

  const handleNavigateLink = () => {
    setFlyout(null)
    onClose?.()
  }

  return (
    <>
      <aside
        ref={asideRef}
        aria-label="Primary Sidebar Navigation"
        className={`
          fixed md:static inset-y-0 left-0 z-50 md:z-30
          w-64 ${isCollapsed ? 'md:w-16' : 'md:w-60'}
          bg-zinc-950 text-zinc-300 flex flex-col shrink-0 h-screen
          border-r border-zinc-800/80 select-none
          transition-[width,transform] duration-200 ease-in-out shadow-2xl md:shadow-none
          ${isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        `}
      >
        {/* Brand Header */}
        <div
          className={`h-14 border-b border-zinc-800/80 flex items-center shrink-0 bg-zinc-950 ${
            isCollapsed ? 'px-4 md:px-2 md:justify-center justify-between' : 'px-3.5 justify-between'
          }`}
        >
          <div className={`flex items-center space-x-2.5 min-w-0 ${isCollapsed ? 'md:hidden' : ''}`}>
            <div className="w-7 h-7 rounded-lg bg-zinc-900 flex items-center justify-center text-white shrink-0 border border-zinc-800 shadow-xs">
              <ShieldCheck className="w-4 h-4 text-zinc-100" />
            </div>
            <div className="truncate">
              <div className="flex items-center gap-1.5">
                <h1 className="font-bold text-xs tracking-tight text-white leading-none">
                  AVO ERP
                </h1>
                <span className="text-[9px] px-1.5 py-0.5 rounded font-mono font-semibold bg-zinc-800 text-zinc-300 border border-zinc-700/60 leading-none">
                  v2.0
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="text-[10px] text-zinc-400 block leading-none font-medium truncate">
                  Enterprise Core
                </span>
              </div>
            </div>
          </div>

          {/* Desktop Collapse / Expand Toggle Button */}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={() => {
                setFlyout(null)
                onToggleCollapse()
              }}
              className="hidden md:inline-flex p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer shrink-0"
              title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
              aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!isCollapsed}
            >
              {isCollapsed ? (
                <PanelLeftOpen className="w-4 h-4 text-zinc-200" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}

          {/* Mobile Close Button */}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-850 md:hidden cursor-pointer"
            title="Close Navigation Menu"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Menu */}
        <nav className={`flex-1 py-3 space-y-3.5 overflow-y-auto custom-scrollbar ${isCollapsed ? 'px-2.5 md:px-2' : 'px-2.5'}`}>
          {/* WORKSPACE & OVERVIEW */}
          <div className="space-y-1">
            <div className={`px-2 py-0.5 text-[9px] font-bold text-zinc-500 uppercase tracking-widest flex items-center justify-between ${isCollapsed ? 'md:hidden' : ''}`}>
              <span>Workspace</span>
            </div>
            <Link
              to="/dashboard"
              onClick={handleNavigateLink}
              title={user?.role_type === 'Service Desk' ? 'Helpdesk & Service Desk' : 'Enterprise Overview'}
              aria-label={user?.role_type === 'Service Desk' ? 'Helpdesk & Service Desk' : 'Enterprise Overview'}
              className={`flex items-center px-2.5 py-2 rounded-md text-xs transition-all ${
                isCollapsed ? 'md:justify-center md:px-0' : ''
              } ${
                isDashboardPath
                  ? 'bg-zinc-900 text-white font-medium border border-zinc-800 shadow-2xs'
                  : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
              }`}
            >
              {user?.role_type === 'Service Desk' ? (
                <Headphones className={`w-4 h-4 shrink-0 ${isCollapsed ? 'md:mr-0 mr-2' : 'mr-2'} ${isDashboardPath ? 'text-white' : 'text-zinc-400'}`} />
              ) : (
                <LayoutDashboard className={`w-4 h-4 shrink-0 ${isCollapsed ? 'md:mr-0 mr-2' : 'mr-2'} ${isDashboardPath ? 'text-white' : 'text-zinc-400'}`} />
              )}
              <span className={`truncate ${isCollapsed ? 'md:hidden' : ''}`}>
                {user?.role_type === 'Service Desk' ? 'Helpdesk & Service Desk' : 'Enterprise Overview'}
              </span>
            </Link>
          </div>

          {/* SUPERADMIN SECTION */}
          {hasSuperadmin && (
            <div className="space-y-1 pt-2 border-t border-zinc-900">
              <div className={`px-2 py-0.5 text-[9px] font-bold text-zinc-500 uppercase tracking-widest flex items-center justify-between ${isCollapsed ? 'md:hidden' : ''}`}>
                <span className="flex items-center gap-1">
                  <Crown className="w-3 h-3 text-zinc-400" />
                  Superadmin
                </span>
              </div>

              <div className="space-y-1 mt-1">
                {/* - Users & Access */}
                <div>
                  <button
                    type="button"
                    title="Users & Access"
                    aria-label="Users & Access"
                    aria-expanded={isDesktopCollapsed ? flyout?.key === 'users' : isUsersOpen}
                    onClick={(e) =>
                      handleGroupTriggerClick('users', e, () =>
                        setManualGroups((p) => ({ ...p, users: !isUsersOpen }))
                      )
                    }
                    className={`w-full flex items-center px-2.5 py-2 rounded-md text-xs transition-all cursor-pointer ${
                      isCollapsed ? 'md:justify-center md:px-0 justify-between' : 'justify-between'
                    } ${
                      isUsersPath || (isDesktopCollapsed && flyout?.key === 'users')
                        ? 'bg-zinc-900 text-white font-medium border border-zinc-800 shadow-2xs'
                        : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center truncate">
                      <Users
                        className={`w-4 h-4 shrink-0 ${isCollapsed ? 'md:mr-0 mr-2' : 'mr-2'} ${isUsersPath ? 'text-white' : 'text-zinc-400'}`}
                      />
                      <span className={`truncate ${isCollapsed ? 'md:hidden' : ''}`}>Users & Access</span>
                    </div>
                    <span className={isCollapsed ? 'md:hidden' : ''}>
                      {isUsersOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0 ml-1" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0 ml-1" />
                      )}
                    </span>
                  </button>

                  {isUsersOpen && (
                    <div className={`space-y-0.5 ml-3 pl-2.5 border-l border-zinc-800/80 pt-1 mt-0.5 ${isCollapsed ? 'md:hidden' : ''}`}>
                      {userSubItems.map((item) => {
                        const Icon = item.icon
                        const isActive = location.pathname === item.path
                        return (
                          <Link
                            key={item.path}
                            to={item.path}
                            onClick={handleNavigateLink}
                            className={`flex items-center px-2 py-1.5 rounded-md text-[11px] transition-all ${
                              isActive
                                ? 'bg-zinc-800 text-white font-medium border border-zinc-700/60 shadow-2xs'
                                : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                            }`}
                          >
                            <Icon className={`w-3 h-3 mr-2 shrink-0 ${isActive ? 'text-white' : 'text-zinc-500'}`} />
                            <span className="truncate">{item.name}</span>
                          </Link>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* - Emails */}
                <Link
                  to="/email/templates"
                  onClick={handleNavigateLink}
                  title="Emails"
                  aria-label="Emails"
                  className={`flex items-center px-2.5 py-2 rounded-md text-xs transition-all ${
                    isCollapsed ? 'md:justify-center md:px-0' : ''
                  } ${
                    isEmailPath
                      ? 'bg-zinc-900 text-white font-medium border border-zinc-800 shadow-2xs'
                      : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                  }`}
                >
                  <Mail
                    className={`w-4 h-4 shrink-0 ${isCollapsed ? 'md:mr-0 mr-2' : 'mr-2'} ${isEmailPath ? 'text-white' : 'text-zinc-400'}`}
                  />
                  <span className={`truncate ${isCollapsed ? 'md:hidden' : ''}`}>Emails</span>
                </Link>

                {/* - Masters */}
                <div>
                  <button
                    type="button"
                    title="Masters"
                    aria-label="Masters"
                    aria-expanded={isDesktopCollapsed ? flyout?.key === 'masters' : isMastersOpen}
                    onClick={(e) =>
                      handleGroupTriggerClick('masters', e, () =>
                        setManualGroups((p) => ({ ...p, masters: !isMastersOpen }))
                      )
                    }
                    className={`w-full flex items-center px-2.5 py-2 rounded-md text-xs transition-all cursor-pointer ${
                      isCollapsed ? 'md:justify-center md:px-0 justify-between' : 'justify-between'
                    } ${
                      isMastersPath || (isDesktopCollapsed && flyout?.key === 'masters')
                        ? 'bg-zinc-900 text-white font-medium border border-zinc-800 shadow-2xs'
                        : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center truncate">
                      <Database
                        className={`w-4 h-4 shrink-0 ${isCollapsed ? 'md:mr-0 mr-2' : 'mr-2'} ${isMastersPath ? 'text-white' : 'text-zinc-400'}`}
                      />
                      <span className={`truncate ${isCollapsed ? 'md:hidden' : ''}`}>Masters</span>
                    </div>
                    <span className={isCollapsed ? 'md:hidden' : ''}>
                      {isMastersOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0 ml-1" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0 ml-1" />
                      )}
                    </span>
                  </button>

                  {isMastersOpen && (
                    <ul className={`space-y-0.5 ml-3 pl-2.5 border-l border-zinc-800/80 pt-1 mt-0.5 list-none ${isCollapsed ? 'md:hidden' : ''}`}>
                      <li>
                        <button
                          type="button"
                          aria-expanded={isLocationOpen}
                          onClick={() => setManualGroups((p) => ({ ...p, location: !isLocationOpen }))}
                          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[11px] transition-all cursor-pointer ${
                            isLocationPath
                              ? 'bg-zinc-900 text-white font-medium border border-zinc-800/80'
                              : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                          }`}
                        >
                          <span className="flex items-center truncate">
                            <MapPinned
                              className={`w-3 h-3 mr-2 shrink-0 ${isLocationPath ? 'text-white' : 'text-zinc-500'}`}
                            />
                            <span className="truncate">Location</span>
                          </span>
                          {isLocationOpen ? (
                            <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0 ml-1" />
                          ) : (
                            <ChevronRight className="w-3 h-3 text-zinc-500 shrink-0 ml-1" />
                          )}
                        </button>

                        {isLocationOpen && (
                          <ul className="space-y-0.5 ml-2.5 pl-2.5 border-l border-zinc-800/80 pt-0.5 mt-0.5 list-none">
                            {locationSubItems.map((item) => {
                              const Icon = item.icon
                              const isActive =
                                location.pathname === item.path ||
                                ((location.pathname === '/masters' || location.pathname === '/masters/location') &&
                                  item.path === '/masters/cities')
                              return (
                                <li key={item.path}>
                                  <Link
                                    to={item.path}
                                    onClick={handleNavigateLink}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`flex items-center px-2 py-1.5 rounded-md text-[11px] transition-all ${
                                      isActive
                                        ? 'bg-zinc-800 text-white font-medium border border-zinc-700/60 shadow-2xs'
                                        : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                                    }`}
                                  >
                                    <Icon className={`w-3 h-3 mr-2 shrink-0 ${isActive ? 'text-white' : 'text-zinc-500'}`} />
                                    <span className="truncate">{item.name}</span>
                                  </Link>
                                </li>
                              )
                            })}
                          </ul>
                        )}
                      </li>

                      {mastersStandaloneItems.map((item) => {
                        const Icon = item.icon
                        const isActive = location.pathname === item.path
                        return (
                          <li key={item.path}>
                            <Link
                              to={item.path}
                              onClick={handleNavigateLink}
                              aria-current={isActive ? 'page' : undefined}
                              className={`flex items-center px-2 py-1.5 rounded-md text-[11px] transition-all ${
                                isActive
                                  ? 'bg-zinc-800 text-white font-medium border border-zinc-700/60 shadow-2xs'
                                  : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                              }`}
                            >
                              <Icon className={`w-3 h-3 mr-2 shrink-0 ${isActive ? 'text-white' : 'text-zinc-500'}`} />
                              <span className="truncate">{item.name}</span>
                            </Link>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* COMMERCIAL & BIDDING SECTION */}
          {hasSales && (
            <div className="space-y-1 pt-2 border-t border-zinc-900">
              <div className={`px-2 py-0.5 text-[9px] font-bold text-zinc-500 uppercase tracking-widest flex items-center justify-between ${isCollapsed ? 'md:hidden' : ''}`}>
                <span className="flex items-center gap-1">
                  <TrendingUp className="w-3 h-3 text-zinc-400" />
                  Commercial & Bidding
                </span>
              </div>

              <div className="space-y-1 mt-1">
                <button
                  type="button"
                  title="Sales & Tender Platform"
                  aria-label="Sales & Tender Platform"
                  aria-expanded={isDesktopCollapsed ? flyout?.key === 'sales' : isSalesOpen}
                  onClick={(e) =>
                    handleGroupTriggerClick('sales', e, () => {
                      if (!isSalesPath) {
                        navigate('/sales/leads')
                      } else {
                        setManualGroups((p) => ({ ...p, sales: !isSalesOpen }))
                      }
                    })
                  }
                  className={`w-full flex items-center px-2.5 py-2 rounded-md text-xs transition-all cursor-pointer ${
                    isCollapsed ? 'md:justify-center md:px-0 justify-between' : 'justify-between'
                  } ${
                    isSalesPath || (isDesktopCollapsed && flyout?.key === 'sales')
                      ? 'bg-zinc-900 text-white font-medium border border-zinc-800 shadow-2xs'
                      : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                  }`}
                >
                  <div className="flex items-center truncate">
                    <Briefcase
                      className={`w-4 h-4 shrink-0 ${isCollapsed ? 'md:mr-0 mr-2' : 'mr-2'} ${isSalesPath ? 'text-white' : 'text-zinc-400'}`}
                    />
                    <span className={`truncate ${isCollapsed ? 'md:hidden' : ''}`}>Sales & Tender Platform</span>
                  </div>
                  <span className={isCollapsed ? 'md:hidden' : ''}>
                    {isSalesOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0 ml-1" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0 ml-1" />
                    )}
                  </span>
                </button>

                {isSalesOpen && (
                  <div className={`space-y-0.5 ml-3 pl-2.5 border-l border-zinc-800/80 pt-1 mt-0.5 ${isCollapsed ? 'md:hidden' : ''}`}>
                    {salesSubItems.map((item) => {
                      const Icon = item.icon
                      const isActive =
                        location.pathname === item.path ||
                        (location.pathname === '/sales' && item.path === '/sales/leads')

                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          onClick={handleNavigateLink}
                          className={`flex items-center px-2 py-1.5 rounded-md text-[11px] transition-all ${
                            isActive
                              ? 'bg-zinc-800 text-white font-medium border border-zinc-700/60 shadow-2xs'
                              : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                          }`}
                        >
                          <Icon className={`w-3 h-3 mr-2 shrink-0 ${isActive ? 'text-white' : 'text-zinc-500'}`} />
                          <span className="truncate">{item.name}</span>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </nav>

        {/* User Profile Footer */}
        <div className={`p-3 border-t border-zinc-850 bg-zinc-950 shrink-0 ${isCollapsed ? 'md:px-2' : ''}`}>
          <div className={`flex items-center ${isCollapsed ? 'md:flex-col md:gap-2 justify-between' : 'justify-between'}`}>
            <div
              className="flex items-center space-x-2.5 truncate"
              title={`${user?.name || 'Alexander Vance'} (${user?.designation || user?.role_type || 'Superadmin'})`}
            >
              <div className="w-7 h-7 rounded-full bg-zinc-850 border border-zinc-750 flex items-center justify-center font-bold text-[10px] text-zinc-200 shrink-0 shadow-xs">
                {user?.name ? user.name.substring(0, 2).toUpperCase() : 'AV'}
              </div>
              <div className={`truncate ${isCollapsed ? 'md:hidden' : ''}`}>
                <p className="text-[11px] font-semibold text-zinc-200 truncate leading-tight">
                  {user?.name || 'Alexander Vance'}
                </p>
                <p className="text-[9px] text-zinc-500 truncate leading-tight mt-0.5">
                  {user?.designation || user?.role_type || 'Superadmin'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sign Out of AVO ERP"
              aria-label="Sign Out of AVO ERP"
              className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Fixed Flyout Menu for Collapsed Desktop Rail */}
      {isDesktopCollapsed && flyout && (
        <nav
          ref={flyoutRef}
          tabIndex={-1}
          aria-label="Submenu navigation"
          style={{ top: flyout.top, left: flyout.left }}
          className="fixed z-50 w-56 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-200 shadow-2xl p-1.5 hidden md:block focus:outline-none"
        >
          {flyout.key === 'users' && (
            <div className="space-y-0.5">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-800/80 mb-1">
                Users &amp; Access
              </div>
              {userSubItems.map((item) => {
                const Icon = item.icon
                const isActive = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={handleNavigateLink}
                    className={`flex items-center px-2 py-1.5 rounded-md text-xs transition-colors ${
                      isActive
                        ? 'bg-zinc-800 text-white font-medium'
                        : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 mr-2 shrink-0 text-zinc-400" />
                    <span className="truncate">{item.name}</span>
                  </Link>
                )
              })}
            </div>
          )}

          {flyout.key === 'masters' && (
            <div className="space-y-0.5">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-800/80 mb-1">
                Masters
              </div>
              <div className="px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-zinc-500">
                Location
              </div>
              {locationSubItems.map((item) => {
                const Icon = item.icon
                const isActive =
                  location.pathname === item.path ||
                  ((location.pathname === '/masters' || location.pathname === '/masters/location') &&
                    item.path === '/masters/cities')
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={handleNavigateLink}
                    className={`flex items-center px-2 py-1.5 rounded-md text-xs transition-colors ${
                      isActive
                        ? 'bg-zinc-800 text-white font-medium'
                        : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 mr-2 shrink-0 text-zinc-400" />
                    <span className="truncate">{item.name}</span>
                  </Link>
                )
              })}
              <div className="my-1 border-t border-zinc-800/80" />
              {mastersStandaloneItems.map((item) => {
                const Icon = item.icon
                const isActive = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={handleNavigateLink}
                    className={`flex items-center px-2 py-1.5 rounded-md text-xs transition-colors ${
                      isActive
                        ? 'bg-zinc-800 text-white font-medium'
                        : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 mr-2 shrink-0 text-zinc-400" />
                    <span className="truncate">{item.name}</span>
                  </Link>
                )
              })}
            </div>
          )}

          {flyout.key === 'sales' && (
            <div className="space-y-0.5">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-800/80 mb-1">
                Sales &amp; Tender Platform
              </div>
              {salesSubItems.map((item) => {
                const Icon = item.icon
                const isActive =
                  location.pathname === item.path ||
                  (location.pathname === '/sales' && item.path === '/sales/leads')
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={handleNavigateLink}
                    className={`flex items-center px-2 py-1.5 rounded-md text-xs transition-colors ${
                      isActive
                        ? 'bg-zinc-800 text-white font-medium'
                        : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 mr-2 shrink-0 text-zinc-400" />
                    <span className="truncate">{item.name}</span>
                  </Link>
                )
              })}
            </div>
          )}
        </nav>
      )}
    </>
  )
}
