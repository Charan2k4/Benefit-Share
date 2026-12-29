import { Navigate } from 'react-router-dom'
import { BackendStatus } from '@/components/BackendStatus'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Logo } from '@/components/Logo'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { WhoAreYou } from '@/components/WhoAreYou'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { startPath } from '@/utils/roles'

/** One question: who are you? The answer decides how somebody logs in or joins. */
export function LandingPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'ready' && role) return <Navigate to={startPath(role)} replace />
  if (status === 'needs-onboarding') return <Navigate to="/onboarding" replace />

  return (
    <div className="flex min-h-dvh flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <BackendStatus />
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-10 pt-4 sm:pt-14">
        <h1 className="text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">{t('landing.title')}</h1>
        <h2 className="mb-3 mt-6 text-xl font-semibold">{t('landing.who')}</h2>
        <WhoAreYou />
        <p className="mt-5">{t('landing.privacy')}</p>
        <p className="mt-2 text-sm text-muted">{t('landing.notGovernment')}</p>
        <p className="mt-2 flex flex-wrap gap-x-6">
          <TextLink to="/volunteer">{t('landing.volunteer')}</TextLink>
          <TextLink to="/privacy">{t('legal.privacy')}</TextLink>
          <TextLink to="/terms">{t('legal.terms')}</TextLink>
        </p>
      </main>
    </div>
  )
}
