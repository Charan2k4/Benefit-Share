import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useI18n } from '@/contexts/I18nContext'
import { EmploymentBadge } from '@/employment/ui'
import type { EmploymentSummary } from '@/types/api'
import { formatDate, formatMoney } from '@/utils/money'

/** One employment as a tappable row: who, what work, since when, salary. */
export function EmploymentLink({ employment, to }: { employment: EmploymentSummary; to: string }) {
  const { t, language } = useI18n()
  const counterpart = employment.employer
    ? (employment.employer.household_name ?? employment.employer.full_name)
    : (employment.worker?.full_name ?? '')
  return (
    <Link to={to} className="flex items-center justify-between gap-3 rounded-xl border border-sand-200 bg-white p-4 hover:border-brand-500 hover:bg-brand-50">
      <div className="min-w-0 space-y-0.5">
        <p className="font-bold">{counterpart}</p>
        {employment.employer?.household_name && <p className="text-sm text-muted">{employment.employer.full_name}</p>}
        <p className="text-sm text-muted">{employment.work_description}</p>
        <p className="text-sm text-muted">
          {employment.status === 'active'
            ? t('work.startedOn', { date: formatDate(employment.start_date, language) })
            : t('work.endedOn', { date: formatDate(employment.end_date, language) })}
          {employment.current_salary && ` · ${t('work.perMonth', { amount: formatMoney(employment.current_salary, language) })}`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <EmploymentBadge status={employment.status} />
        <ChevronRight className="size-5 text-muted" aria-hidden />
      </div>
    </Link>
  )
}
