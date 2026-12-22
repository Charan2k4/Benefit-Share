import { Loader2 } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'

export function Spinner({ label }: { label?: string }) {
  const { t } = useI18n()
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-10 text-muted">
      <Loader2 className="size-6 animate-spin text-brand-600" aria-hidden />
      <span>{label ?? t('common.loading')}</span>
    </div>
  )
}

export function FullPageSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Spinner />
    </div>
  )
}
