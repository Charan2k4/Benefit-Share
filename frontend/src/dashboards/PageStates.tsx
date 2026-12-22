import { RefreshCw } from 'lucide-react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'
import type { ApiError } from '@/services/apiClient'

export function LoadError({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const { t } = useI18n()
  return (
    <div className="space-y-4">
      <Alert tone="error" title={t('errors.loadTitle')}>
        {error.message}
      </Alert>
      <Button variant="secondary" onClick={onRetry} icon={<RefreshCw className="size-5" aria-hidden />}>
        {t('common.tryAgain')}
      </Button>
    </div>
  )
}

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
    </div>
  )
}
