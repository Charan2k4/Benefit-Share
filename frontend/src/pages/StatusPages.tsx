import { ShieldAlert, SearchX } from 'lucide-react'
import { Logo } from '@/components/Logo'
import { SignedInAs } from '@/components/SignedInAs'
import { ButtonLink } from '@/components/ui/Button'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { dashboardPath } from '@/utils/roles'

function StatusPage({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  const { t } = useI18n()
  const { role } = useAuth()
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 p-6 text-center">
      <Logo />
      <span className="rounded-full bg-terracotta-100 p-4 text-terracotta-800">{icon}</span>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-muted">{body}</p>
      <SignedInAs />
      <ButtonLink to={role ? dashboardPath(role) : '/'}>{role ? t('nav.goToDashboard') : t('nav.goHome')}</ButtonLink>
    </main>
  )
}

/** Shown when a signed-in user opens another role's page, e.g. by typing its URL. */
export function UnauthorizedPage() {
  const { t } = useI18n()
  return <StatusPage icon={<ShieldAlert className="size-8" aria-hidden />} title={t('errors.unauthorizedTitle')} body={t('errors.unauthorized')} />
}

export function NotFoundPage() {
  const { t } = useI18n()
  return <StatusPage icon={<SearchX className="size-8" aria-hidden />} title={t('errors.notFoundTitle')} body={t('errors.notFound')} />
}
