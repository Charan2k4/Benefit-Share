import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from '@/contexts/I18nContext'

/** The server may be asleep. After a few seconds we say that waiting is normal. */
const SLOW_AFTER = 6_000

export function Spinner({ label }: { label?: string }) {
  const { t } = useI18n()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" className="flex items-center justify-center gap-3 px-4 py-10 text-muted">
      <Loader2 className="size-6 shrink-0 animate-spin text-brand-600" aria-hidden />
      <span>{slow ? t('common.loadingSlow') : (label ?? t('common.loading'))}</span>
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
