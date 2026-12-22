import { RefreshCw } from 'lucide-react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Logo } from '@/components/Logo'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'

export function ProfileLoadError() {
  const { error, refreshProfile, signOut } = useAuth()
  const { t } = useI18n()
  const inactive = error?.code === 'account_inactive'
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-6 p-6">
      <Logo />
      <Alert tone="error" title={inactive ? t('errors.accountInactiveTitle') : t('errors.profileLoadTitle')}>
        {inactive ? t('errors.accountInactive') : t('errors.profileLoad')}
      </Alert>
      <div className="flex flex-wrap gap-3">
        {!inactive && (
          <Button onClick={() => void refreshProfile()} icon={<RefreshCw className="size-5" aria-hidden />}>
            {t('common.tryAgain')}
          </Button>
        )}
        <Button variant="secondary" onClick={() => void signOut()}>
          {t('nav.logout')}
        </Button>
      </div>
    </main>
  )
}
