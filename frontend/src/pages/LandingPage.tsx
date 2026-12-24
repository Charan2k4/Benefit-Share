import { Building2, House, UserRound } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { BackendStatus } from '@/components/BackendStatus'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Logo } from '@/components/Logo'
import { ChoiceLink } from '@/components/ui/ChoiceLink'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { startPath } from '@/utils/roles'

/** One question: who are you? The answer opens the right way to log in or join. */
export function LandingPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'ready' && role) return <Navigate to={startPath(role)} replace />
  if (status === 'needs-onboarding') return <Navigate to="/onboarding" replace />

  return (
    <div className="flex min-h-dvh flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-10 pt-6 sm:pt-14">
        <h1 className="text-2xl font-bold leading-snug tracking-tight text-ink sm:text-3xl">{t('landing.title')}</h1>
        <h2 className="mt-8 text-xl font-bold">{t('landing.who')}</h2>
        <div className="mt-4 space-y-4">
          <ChoiceLink to="/login?with=phone" main icon={<UserRound className="size-8" aria-hidden />} title={t('landing.worker')} hint={t('landing.workerHint')} />
          <ChoiceLink to="/login?with=email" icon={<House className="size-8" aria-hidden />} title={t('landing.employer')} hint={t('landing.employerHint')} />
          <ChoiceLink
            to="/login?with=email&for=organisation"
            icon={<Building2 className="size-8" aria-hidden />}
            title={t('landing.organisation')}
            hint={t('landing.organisationHint')}
          />
        </div>
        <TextLink to="/volunteer" className="mt-4">
          {t('landing.volunteer')}
        </TextLink>
        <p className="mt-4 text-sm text-muted">{t('landing.privacy')}</p>
      </main>
      <footer className="pb-6">
        <BackendStatus />
      </footer>
    </div>
  )
}
