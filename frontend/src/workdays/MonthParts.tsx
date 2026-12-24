/** Month heading with arrows, and the month in figures. */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import type { WorkMonth } from '@/types/api'
import { addMonths, formatMonth } from '@/utils/money'
import { useWorkText } from '@/workdays/text'

function Arrow({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="inline-flex size-12 items-center justify-center rounded-xl border border-sand-300 bg-white text-ink hover:bg-sand-100">
      {children}
    </button>
  )
}

export function MonthNav({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  const { t, language } = useI18n()
  return (
    <div className="flex items-center justify-between gap-3">
      <Arrow label={t('calendar.previous')} onClick={() => onChange(addMonths(month, -1))}>
        <ChevronLeft className="size-6" aria-hidden />
      </Arrow>
      <h2 aria-live="polite" className="text-xl font-bold text-ink">
        {formatMonth(month, language)}
      </h2>
      <Arrow label={t('calendar.next')} onClick={() => onChange(addMonths(month, 1))}>
        <ChevronRight className="size-6" aria-hidden />
      </Arrow>
    </div>
  )
}

/** Days and hours always; everything else only when there is something to say. */
export function MonthFacts({ summary }: { summary: WorkMonth }) {
  const { t } = useI18n()
  const text = useWorkText()
  const rows: [string, number][] = [
    [t('days.leave', { count: summary.leave_days }), summary.leave_days],
    [t('days.holidays', { count: summary.holiday_days }), summary.holiday_days],
    [t('days.late', { count: summary.late_days }), summary.late_days],
    [t('days.missing', { count: summary.days_without_record }), summary.days_without_record],
    [t('days.waiting', { count: summary.waiting }), summary.waiting],
    [t('days.disputed', { count: summary.disputed }), summary.disputed],
  ]
  return (
    <ul className="space-y-1">
      <li className="font-semibold">{t('days.worked', { count: summary.worked_days })}</li>
      {summary.worked_minutes > 0 && <li className="font-semibold">{t('days.hours', { duration: text.duration(summary.worked_minutes) })}</li>}
      {rows
        .filter(([, count]) => count > 0)
        .map(([line]) => (
          <li key={line} className="text-muted">
            {line}
          </li>
        ))}
    </ul>
  )
}
