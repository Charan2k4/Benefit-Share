import { LogOut, UserRound } from 'lucide-react'
import { Suspense, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Logo } from '@/components/Logo'
import { NotificationBell } from '@/components/NotificationBell'
import { ClosingBanner, ConnectionBanner, DemoBanner } from '@/components/StatusBanners'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { cn } from '@/utils/cn'

export interface NavItem {
  to: string
  label: string
  /** A shorter word for the bottom bar, where five entries share the width of a phone. */
  short?: string
  icon: ReactNode
  /** Only in the menu of large screens. On phones the bottom bar has room for a few words. */
  wideOnly?: boolean
}

interface DashboardLayoutProps {
  nav: NavItem[]
  /** Label shown under the user's name, e.g. "Worker". */
  roleLabel: string
  /** Where the pages of this role start, e.g. "/worker". */
  base: string
}

/**
 * Shared shell for all dashboards: a header, a sidebar on large screens and a
 * bottom navigation bar on phones. Messages, language and the profile are
 * always in the header. On phones, logging out is on the Profile page.
 */
export function DashboardLayout({ nav, roleLabel, base }: DashboardLayoutProps) {
  const { profile, signOut } = useAuth()
  const { t } = useI18n()

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded focus:bg-white focus:p-2">
        {t('nav.skipToContent')}
      </a>
      <DemoBanner />
      <header className="sticky top-0 z-20 border-b border-sand-300 bg-white pt-[env(safe-area-inset-top)] print:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2 sm:px-6">
          <Logo narrow />
          <div className="flex items-center gap-1 sm:gap-3">
            <div className="hidden text-right md:block">
              <p className="text-sm font-semibold leading-tight">{profile?.full_name}</p>
              <p className="text-xs text-muted">{roleLabel}</p>
            </div>
            <NotificationBell to={`${base}/notifications`} />
            <LanguageSwitcher />
            <Link to={`${base}/profile`} aria-label={t('nav.profile')} className="inline-flex size-12 shrink-0 items-center justify-center rounded-lg text-brand-700 hover:bg-sand-100">
              <UserRound className="size-6" aria-hidden />
            </Link>
            <button
              type="button"
              onClick={() => void signOut()}
              className="hidden min-h-12 items-center gap-2 rounded-lg border border-sand-300 px-3 text-sm font-semibold hover:bg-sand-100 lg:inline-flex"
            >
              <LogOut className="size-5" aria-hidden />
              {t('nav.logout')}
            </button>
          </div>
        </div>
        <ConnectionBanner />
      </header>
      <ClosingBanner />

      <div className="mx-auto flex max-w-6xl gap-8 px-4 sm:px-6">
        <nav aria-label={t('nav.main')} className="sticky top-20 hidden h-fit w-60 shrink-0 space-y-1 py-6 lg:block print:hidden!">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex min-h-12 items-center gap-3 rounded-lg px-3 font-medium text-ink transition-colors hover:bg-sand-100',
                  isActive && 'bg-brand-700 text-white hover:bg-brand-700',
                )
              }
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
        </nav>
        <main id="main" className="min-w-0 flex-1 pb-32 pt-6 lg:pb-12">
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav
        aria-label={t('nav.main')}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-sand-300 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
      >
        <ul className="mx-auto flex max-w-xl">
          {nav.filter((item) => !item.wideOnly).map((item) => (
            <li key={item.to} className="min-w-0 flex-1">
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-18 flex-col items-center justify-start gap-1 px-0.5 pt-2 text-center text-xs font-semibold leading-tight text-muted',
                    isActive && 'text-brand-700',
                  )
                }
              >
                {item.icon}
                {item.short ?? item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
