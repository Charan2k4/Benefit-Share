import { Alert } from '@/components/ui/Alert'
import { Logo } from '@/components/Logo'
import { useI18n } from '@/contexts/I18nContext'

/** Shown when the Supabase environment variables are missing. */
export function ConfigurationError() {
  const { t } = useI18n()
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-6 p-6">
      <Logo />
      <Alert tone="error" title={t('config.title')}>
        <p>{t('config.body')}</p>
        <p className="mt-2 font-mono text-xs">frontend/.env.local → VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY</p>
      </Alert>
    </main>
  )
}
