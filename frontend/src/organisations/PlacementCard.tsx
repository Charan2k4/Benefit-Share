import type { ReactNode } from 'react'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import type { Placement } from '@/types/api'
import { formatDate } from '@/utils/money'

const TONE: Partial<Record<Placement['status'], StatusTone>> = { active: 'success', proposed: 'warning', accepted: 'warning', on_leave: 'warning' }

/** The status of a placement as a sentence, in the words of the person reading it. */
export function PlacementStatusText({ placement, viewer }: { placement: Placement; viewer: 'agency' | 'worker' | 'employer' }) {
  const { t, language } = useI18n()
  const until = placement.status === 'on_leave' && placement.leave_until
  return (
    <StatusText tone={TONE[placement.status]}>
      {t(`placement.${viewer}.${placement.status}`)}
      {until && ` ${t('placement.leaveUntil', { date: formatDate(placement.leave_until, language) })}`}
    </StatusText>
  )
}

/** One placement: who, where, what was agreed, and what can be done now. */
export function PlacementRow({ placement, viewer, title, children }: { placement: Placement; viewer: 'agency' | 'worker' | 'employer'; title: string; children?: ReactNode }) {
  const { t, language } = useI18n()
  const { household } = placement
  const place = [household.society_name, household.city].filter(Boolean).join(', ')
  return (
    <li className="space-y-2 py-4">
      <p className="text-lg font-semibold">{title}</p>
      <PlacementStatusText placement={placement} viewer={viewer} />
      <div className="text-sm text-muted">
        <p>{[placement.work_description, placement.work_schedule].filter(Boolean).join(' · ')}</p>
        {viewer !== 'employer' && place && <p>{place}</p>}
        {placement.start_date && <p>{t('placement.startsOn', { date: formatDate(placement.start_date, language) })}</p>}
        {placement.closed_at && <p>{t('placement.closedOn', { date: formatDate(placement.closed_at, language) })}</p>}
      </div>
      {placement.message && viewer === 'worker' && <p className="rounded-xl bg-sand-50 p-3">{placement.message}</p>}
      {placement.close_reason && <p className="text-sm text-muted">{t('employment.endedReason', { reason: placement.close_reason })}</p>}
      {children}
    </li>
  )
}
