import type { ReactNode } from 'react'
import { RowLink } from '@/components/ui/RowLink'
import { useI18n } from '@/contexts/I18nContext'
import type { EmploymentSummary } from '@/types/api'
import { formatDate, formatMoney } from '@/utils/money'

/** One employment as a tappable row: who, what work, since when, salary. `children`: one more line, for example what is owed. */
export function EmploymentLink({ employment, to, children }: { employment: EmploymentSummary; to: string; children?: ReactNode }) {
  const { t, language } = useI18n()
  const counterpart = employment.employer
    ? (employment.employer.household_name ?? employment.employer.full_name)
    : (employment.worker?.full_name ?? '')
  return (
    <RowLink to={to} title={counterpart}>
      <span className="block">{employment.work_description}</span>
      <span className="block">
        {employment.status === 'active'
          ? t('work.startedOn', { date: formatDate(employment.start_date, language) })
          : t('work.endedOn', { date: formatDate(employment.end_date, language) })}
        {employment.current_salary && ` · ${t('work.perMonth', { amount: formatMoney(employment.current_salary, language) })}`}
      </span>
      {children}
    </RowLink>
  )
}
