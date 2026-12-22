import { Building2, CalendarCheck, LogIn, ShieldCheck, UserPlus, Wallet } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { BackendStatus } from '@/components/BackendStatus'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Logo } from '@/components/Logo'
import { ButtonLink } from '@/components/ui/Button'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { DASHBOARD_PATH } from '@/utils/roles'

export function LandingPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'ready' && role) return <Navigate to={DASHBOARD_PATH[role]} replace />
  if (status === 'needs-onboarding') return <Navigate to="/onboarding" replace />

  const points = [
    { icon: <CalendarCheck className="size-5" aria-hidden />, text: t('landing.point1') },
    { icon: <Wallet className="size-5" aria-hidden />, text: t('landing.point2') },
    { icon: <Building2 className="size-5" aria-hidden />, text: t('landing.point3') },
  ]

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-10 px-4 py-8 sm:px-6 md:grid-cols-2">
        <div>
          <h1 className="text-3xl font-bold leading-tight tracking-tight text-ink sm:text-4xl">{t('landing.title')}</h1>
          <p className="mt-4 text-lg text-muted">{t('landing.subtitle')}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <ButtonLink to="/login" size="lg" icon={<LogIn className="size-5" aria-hidden />}>
              {t('auth.login')}
            </ButtonLink>
            <ButtonLink to="/register" size="lg" variant="secondary" icon={<UserPlus className="size-5" aria-hidden />}>
              {t('auth.createAccount')}
            </ButtonLink>
          </div>
        </div>
        <ul className="space-y-3 rounded-3xl border border-sand-200 bg-white p-6 shadow-sm">
          {points.map((point) => (
            <li key={point.text} className="flex items-start gap-3">
              <span className="rounded-lg bg-brand-50 p-2 text-brand-700">{point.icon}</span>
              <span className="pt-1.5 text-base">{point.text}</span>
            </li>
          ))}
          <li className="flex items-start gap-3 border-t border-sand-200 pt-4 text-sm text-muted">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
            {t('landing.privacy')}
          </li>
        </ul>
      </main>
      <footer className="flex justify-center pb-6">
        <BackendStatus />
      </footer>
    </div>
  )
}
