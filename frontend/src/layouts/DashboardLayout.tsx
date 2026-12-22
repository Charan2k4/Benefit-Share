import { LogOut } from 'lucide-react'
import { Suspense, type ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Logo } from '@/components/Logo'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { cn } from '@/utils/cn'

export interface NavItem {
  to: string
  label: string
  icon: ReactNode
}

interface DashboardLayoutProps {
  nav: NavItem[]
  /** Label shown under the user's name, e.g. "Worker". */
  roleLabel: string
  /** Larger text and controls for the worker experience. */
  comfortable?: boolean
}

/**
 * Shared shell for all dashboards: a header, a sidebar on large screens and a
 * bottom navigation bar on phones (thumb-friendly, always visible).
 */
export function DashboardLayout({ nav, roleLabel, comfortable = false }: DashboardLayoutProps) {
  const { profile, signOut } = useAuth()
  const { t } = useI18n()

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex items-center gap-3 rounded-xl px-3 py-2.5 font-medium transition-colors',
      isActive ? 'bg-brand-700 text-white' : 'text-ink hover:bg-sand-100',
    )

  return (
    <div className={cn('min-h-dvh', comfortable && 'text-lg')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-white focus:p-2">
        {t('nav.skipToContent')}
      </a>
      <header className="sticky top-0 z-20 border-b border-sand-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Logo />
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="hidden sm:block">
              <LanguageSwitcher />
            </div>
            <div className="hidden text-right md:block">
              <p className="text-sm font-semibold leading-tight">{profile?.full_name}</p>
              <p className="text-xs text-muted">{roleLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-sand-300 px-3 text-sm font-semibold hover:bg-sand-100"
            >
              <LogOut className="size-5" aria-hidden />
              <span>{t('nav.logout')}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl gap-8 px-4 sm:px-6">
        <nav aria-label={t('nav.main')} className="sticky top-20 hidden h-fit w-56 shrink-0 space-y-1 py-6 lg:block">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} className={linkClass}>
              {item.icon}
              {item.label}
            </NavLink>
          ))}
        </nav>
        <main id="main" className="min-w-0 flex-1 pb-28 pt-6 lg:pb-12">
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav
        aria-label={t('nav.main')}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-sand-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="mx-auto flex max-w-md">
          {nav.map((item) => (
            <li key={item.to} className="flex-1">
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-16 flex-col items-center justify-center gap-1 text-sm font-semibold',
                    isActive ? 'text-brand-700' : 'text-muted',
                  )
                }
              >
                {item.icon}
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
