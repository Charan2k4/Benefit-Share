import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'
import { useWayBack } from '@/contexts/NavContext'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import type { ApiError } from '@/services/apiClient'

export function LoadError({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const { t, tError } = useI18n()
  return (
    <div className="space-y-4">
      <Alert tone="error" title={t('errors.loadTitle')}>
        {tError(error)}
      </Alert>
      <Button variant="secondary" onClick={onRetry}>
        {t('common.tryAgain')}
      </Button>
    </div>
  )
}

const backClasses = '-ml-2 mb-1 inline-flex min-h-12 items-center gap-1.5 rounded-lg px-2 font-semibold text-brand-700 hover:bg-brand-50'

/**
 * Page heading. `backTo` is the page above this one, `onBack` goes back one step
 * within the page. Without either, pages outside the main menu lead back to Home.
 */
export function PageTitle({ title, subtitle, backTo, onBack }: { title: string; subtitle?: string; backTo?: string; onBack?: () => void }) {
  const { t } = useI18n()
  const wayBack = useWayBack(backTo)
  useDocumentTitle(title)
  const back = (
    <>
      <ArrowLeft className="size-5" aria-hidden />
      {t('common.back')}
    </>
  )
  return (
    <div>
      {onBack ? (
        <button type="button" onClick={onBack} className={backClasses}>
          {back}
        </button>
      ) : (
        wayBack && (
          <Link to={wayBack} className={backClasses}>
            {back}
          </Link>
        )
      )}
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
    </div>
  )
}
