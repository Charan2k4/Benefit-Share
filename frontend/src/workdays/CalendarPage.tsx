import { CircleCheck, CircleHelp, PartyPopper, Plane, Circle } from 'lucide-react'
import { useState } from 'react'
import { Block, RowList, Section } from '@/components/ui/Section'
import { RowLink } from '@/components/ui/RowLink'
import { Alert } from '@/components/ui/Alert'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { WEEKDAYS, weekdayName } from '@/employment/schedule'
import type { Viewer } from '@/employment/job'
import { useAsync } from '@/hooks/useAsync'
import type { TranslationKey } from '@/i18n'
import { api } from '@/services/api'
import type { CalendarData, DayEntry } from '@/types/api'
import { cn } from '@/utils/cn'
import { currentMonth, formatTime, formatWeekday, parseDate } from '@/utils/money'
import { Holidays } from '@/workdays/Holidays'
import { MonthNav } from '@/workdays/MonthParts'
import { RecordStatus } from '@/workdays/RecordRow'
import { useWorkText } from '@/workdays/text'

/** Signs in the calendar. Each has its own shape, so colour is never the only difference. */
const SIGNS = {
  worked: { icon: CircleCheck, color: 'text-brand-600', label: 'calendar.worked' },
  planned: { icon: Circle, color: 'text-brand-700', label: 'calendar.planned' },
  noRecord: { icon: CircleHelp, color: 'text-terracotta-800', label: 'calendar.noRecord' },
  leave: { icon: Plane, color: 'text-ink', label: 'calendar.leave' },
  holiday: { icon: PartyPopper, color: 'text-danger-700', label: 'calendar.holiday' },
} as const satisfies Record<string, { icon: typeof Circle; color: string; label: TranslationKey }>

type Sign = keyof typeof SIGNS

function signOf(entry: DayEntry, day: string, today: string): Sign | null {
  if (entry.records.length > 0) return 'worked'
  if (entry.holiday) return 'holiday'
  if (entry.leave) return 'leave'
  if (entry.visits.length > 0) return day < today ? 'noRecord' : 'planned'
  return null
}

/** The signs of a day over all jobs, each at most once. */
const signsOf = (entries: DayEntry[], day: string, today: string): Sign[] =>
  (Object.keys(SIGNS) as Sign[]).filter((sign) => entries.some((entry) => signOf(entry, day, today) === sign))

function MonthGrid({ data, selected, onSelect }: { data: CalendarData; selected: string; onSelect: (day: string) => void }) {
  const { t, language } = useI18n()
  const first = parseDate(`${data.month}-01`)
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const blanks = (first.getDay() + 6) % 7 // Monday is the first column
  const entriesOf = new Map(data.days.map(({ day, entries }) => [day, entries]))
  return (
    <div className="grid grid-cols-7 gap-1">
      {WEEKDAYS.map((day) => (
        <span key={day} aria-hidden className="pb-1 text-center text-sm font-semibold text-muted">
          {weekdayName(day, language)}
        </span>
      ))}
      {Array.from({ length: count }, (_, index) => {
        const day = `${data.month}-${String(index + 1).padStart(2, '0')}`
        const signs = signsOf(entriesOf.get(day) ?? [], day, data.today)
        const words = [formatWeekday(day, language), ...signs.map((sign) => t(SIGNS[sign].label))]
        return (
          <button
            key={day}
            type="button"
            aria-label={words.join(', ')}
            aria-pressed={day === selected}
            aria-current={day === data.today ? 'date' : undefined}
            onClick={() => onSelect(day)}
            style={index === 0 ? { gridColumnStart: blanks + 1 } : undefined}
            className={cn(
              'flex min-h-14 flex-col items-center gap-0.5 rounded-lg border border-transparent px-0.5 py-1.5 hover:bg-sand-100',
              day === data.today && 'border-brand-700 font-semibold',
              day === selected && 'bg-brand-50 ring-2 ring-brand-700',
            )}
          >
            <span className="tabular-nums">{index + 1}</span>
            <span className="flex flex-wrap justify-center gap-px">
              {signs.map((sign) => {
                const Icon = SIGNS[sign].icon
                return <Icon key={sign} className={cn('size-4', SIGNS[sign].color)} aria-hidden />
              })}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function Legend() {
  const { t } = useI18n()
  return (
    <ul aria-label={t('calendar.legend')} className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-sand-200 pt-3 text-sm">
      {Object.entries(SIGNS).map(([sign, { icon: Icon, color, label }]) => (
        <li key={sign} className="inline-flex items-center gap-1.5">
          <Icon className={cn('size-4', color)} aria-hidden />
          {t(label)}
        </li>
      ))}
    </ul>
  )
}

/** Everything about one day, one row per job. */
function DayDetails({ data, day, viewer }: { data: CalendarData; day: string; viewer: Viewer }) {
  const { t, language } = useI18n()
  const text = useWorkText()
  const entries = data.days.find((item) => item.day === day)?.entries ?? []
  const nameOf = new Map(data.jobs.map((job) => [job.employment_id, job.name]))
  return (
    <Section title={formatWeekday(day, language)}>
      {entries.length === 0 ? (
        <p className="text-muted">{t('calendar.nothing')}</p>
      ) : (
        <RowList>
          {entries.map((entry) => (
            <li key={entry.employment_id} className="space-y-1 py-4">
              <p className="font-semibold">{nameOf.get(entry.employment_id)}</p>
              {entry.holiday && <p>{t('calendar.holidayNamed', { title: entry.holiday })}</p>}
              {entry.leave && <p>{t(entry.leave === 'approved' ? 'calendar.leaveApproved' : 'calendar.leavePending')}</p>}
              {entry.visits.length > 0 && (
                <p className="text-muted">
                  {t('calendar.planned')}: {text.visits(entry.visits)}
                </p>
              )}
              {entry.visits
                .filter((visit) => visit.overlaps.length > 0)
                .map((visit) => (
                  <StatusText key={visit.start_time} tone="warning">
                    {t('calendar.overlap', { time: formatTime(visit.start_time, language), homes: visit.overlaps.join(', ') })}
                  </StatusText>
                ))}
              {entry.records.map((record) => (
                <div key={record.id}>
                  <p>
                    {t('calendar.worked')}: {text.times(record)}
                  </p>
                  <RecordStatus record={record} viewer={viewer} />
                </div>
              ))}
            </li>
          ))}
        </RowList>
      )}
    </Section>
  )
}

function Month({ month, viewer }: { month: string; viewer: Viewer }) {
  const { t, language } = useI18n()
  const text = useWorkText()
  const { data, error, loading, reload } = useAsync(() => (viewer === 'worker' ? api.workerCalendar(month) : api.employerCalendar(month)))
  const [chosen, setChosen] = useState<string>()
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const selected = chosen ?? (data.today.startsWith(month) ? data.today : `${month}-01`)
  const base = viewer === 'worker' ? '/worker/work' : '/employer/workers'
  // The first day from today on that has two homes at the same time. Past days cannot be changed any more.
  const clash = data.days.find(({ day, entries }) => day >= data.today && entries.some((entry) => entry.visits.some((visit) => visit.overlaps.length > 0)))
  return (
    <div className="space-y-8">
      {clash && (
        <Alert tone="warning" title={t('clash.now')}>
          <button type="button" onClick={() => setChosen(clash.day)} className="min-h-12 text-left font-semibold underline underline-offset-4">
            {t('calendar.overlapShow', { date: formatWeekday(clash.day, language) })}
          </button>
        </Alert>
      )}
      <Block>
        <MonthGrid data={data} selected={selected} onSelect={setChosen} />
        <Legend />
      </Block>
      <DayDetails data={data} day={selected} viewer={viewer} />
      {data.jobs.length > 0 && (
        <Section title={t('calendar.month')}>
          <RowList>
            {data.jobs.map(({ employment_id: id, name, summary }) => (
              <li key={id}>
                <RowLink to={`${base}/${id}/days/${month}`} title={name}>
                  <span className="block">{t('days.worked', { count: summary.worked_days })}</span>
                  {summary.worked_minutes > 0 && <span className="block">{t('days.hours', { duration: text.duration(summary.worked_minutes) })}</span>}
                  {summary.leave_days > 0 && <span className="block">{t('days.leave', { count: summary.leave_days })}</span>}
                  {summary.waiting > 0 && <span className="block">{t('days.waiting', { count: summary.waiting })}</span>}
                </RowLink>
              </li>
            ))}
          </RowList>
        </Section>
      )}
      {viewer === 'employer' && <Holidays onChanged={reload} />}
    </div>
  )
}

/** Agreed times, work, leave and holidays of all jobs in one month. */
export function CalendarPage({ viewer }: { viewer: Viewer }) {
  const { t } = useI18n()
  const [month, setMonth] = useState(currentMonth())
  return (
    <div className="max-w-3xl space-y-5">
      <PageTitle title={t('calendar.title')} subtitle={t(viewer === 'worker' ? 'calendar.hint' : 'calendar.employerHint')} backTo={viewer === 'worker' ? '/worker/work' : undefined} />
      <MonthNav month={month} onChange={setMonth} />
      <Month key={month} month={month} viewer={viewer} />
    </div>
  )
}
