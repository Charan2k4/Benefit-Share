import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BackendStatus } from '@/components/BackendStatus'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Logo } from '@/components/Logo'
import { SignedInAs } from '@/components/SignedInAs'
import { DemoBanner } from '@/components/StatusBanners'
import { useI18n } from '@/contexts/I18nContext'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

interface AuthLayoutProps {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  /** Where the Back link above the title leads. */
  backTo?: string
}

/** Centered, single-column layout for login, registration and verification. */
export function AuthLayout({ title, subtitle, children, footer, backTo }: AuthLayoutProps) {
  const { t } = useI18n()
  useDocumentTitle(title)
  return (
    <div className="flex min-h-dvh flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <DemoBanner />
      <BackendStatus />
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Link to="/" aria-label={t('nav.goHome')}>
          <Logo />
        </Link>
        <div className="print:hidden">
          <LanguageSwitcher />
        </div>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-10 pt-2 sm:pt-10">
        <SignedInAs className="mb-3" />
        {backTo && (
          <Link to={backTo} className="-ml-2 mb-1 inline-flex min-h-12 items-center gap-1.5 rounded-lg px-2 font-semibold text-brand-700 hover:bg-brand-50">
            <ArrowLeft className="size-5" aria-hidden />
            {t('common.back')}
          </Link>
        )}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-2 text-muted">{subtitle}</p>}
        <div className="mt-6">{children}</div>
        {footer && <div className="mt-8 text-center text-muted">{footer}</div>}
      </main>

    </div>
  )
}
