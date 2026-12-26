import { Quote } from '@/assistance/HelpParts'
import { useI18n } from '@/contexts/I18nContext'
import type { AidKind, AidPurpose } from '@/types/api'
import { formatDate, formatMoney } from '@/utils/money'

interface Facts {
  kind: AidKind
  purpose: AidPurpose
  amount: string | null
  repay_plan: string | null
  message: string | null
  needed_by: string | null
}

/** What a request says, the same words for the worker and for the homes. */
export function AidFacts({ kind, purpose, amount, repay_plan: plan, message, needed_by: day }: Facts) {
  const { t, language } = useI18n()
  return (
    <div className="space-y-2">
      <p className="text-lg font-semibold">
        {t(`aid.${purpose}`)}
        {amount !== null && `: ${formatMoney(amount, language)}`}
      </p>
      <p>{t(`aid.kindSays.${kind}`)}</p>
      {plan && <p>{t('aid.repaySays', { plan })}</p>}
      {day && <p className="text-sm text-muted">{t('aid.until', { date: formatDate(day, language) })}</p>}
      {message && <Quote>{message}</Quote>}
    </div>
  )
}
