import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { Disclosure } from '@/components/ui/Disclosure'
import { RowLink } from '@/components/ui/RowLink'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { TodayWork } from '@/types/api'
import { formatDate, formatTime } from '@/utils/money'
import { FinishTimeForm } from '@/workdays/FinishTimeForm'
import { useWorkText } from '@/workdays/text'

/** Something was agreed for today, or something has already happened. */
const somethingToday = (job: TodayWork) => Boolean(job.open_record || job.visits.length || job.records.length || job.holiday || job.leave)

/** Without agreed times, any day can be a work day. */
const concernsWorker = (job: TodayWork) => somethingToday(job) || !job.has_times

/** What the worker needs to know about one home today, and the one button that fits. */
function TodayJob({ job, onChanged }: { job: TodayWork; onChanged: () => void }) {
  const { t } = useI18n()
  const text = useWorkText()
  const { busy, error, run } = useSubmit()
  const open = job.open_record
  const finished = job.records.filter((record) => record.check_out_at)
  const worked = finished.reduce((sum, record) => sum + (record.minutes ?? 0), 0)
  const dayOff = !open && finished.length === 0 && (job.holiday || job.leave === 'approved')

  const start = async () => {
    if (await run(() => api.checkIn(job.employment_id))) onChanged()
  }
  const finish = async (id: string) => {
    if (await run(() => api.checkOut(id))) onChanged()
  }

  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{job.name}</p>
        {open && !open.end_time_needed && <p className="font-medium text-brand-700">{t('today.started', { time: text.clock(open.check_in_at) })}</p>}
        {!open && job.holiday && <p>{t('today.holiday', { title: job.holiday })}</p>}
        {!open && !job.holiday && job.leave === 'approved' && <p>{t('today.leaveApproved')}</p>}
        {!open && !dayOff && (
          <p className="text-muted">
            {job.visits.length > 0 ? t('today.planned', { times: text.visits(job.visits) }) : t(job.has_times ? 'today.free' : 'today.anyTime')}
          </p>
        )}
        {job.leave === 'pending' && <StatusText tone="warning">{t('today.leavePending')}</StatusText>}
        {worked > 0 && <p>{t('today.worked', { duration: text.duration(worked) })}</p>}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {open?.end_time_needed ? (
        <FinishTimeForm record={open} onSaved={onChanged} />
      ) : open ? (
        <Button size="lg" className="w-full sm:w-auto" onClick={() => void finish(open.id)} loading={busy}>
          {t('today.finish')}
        </Button>
      ) : (
        !dayOff && (
          <Button
            size="lg"
            // Everything agreed for today is done: coming back is possible, but not expected.
            variant={finished.length > 0 && finished.length >= job.visits.length ? 'secondary' : 'primary'}
            className="w-full sm:w-auto"
            onClick={() => void start()}
            loading={busy}
          >
            {t(finished.length > 0 ? 'today.startAgain' : 'today.start')}
          </Button>
        )
      )}
    </li>
  )
}

/** Worker home: start and finish work, one row per home that matters today. */
export function WorkToday({ jobs, onChanged }: { jobs: TodayWork[]; onChanged: () => void }) {
  const { t } = useI18n()
  const [showOthers, setShowOthers] = useState(false)
  const today = jobs.filter(concernsWorker)
  const others = jobs.filter((job) => !concernsWorker(job))
  const row = (job: TodayWork) => <TodayJob key={job.employment_id} job={job} onChanged={onChanged} />
  return (
    <div className="space-y-3">
      {today.length > 0 ? <RowList>{today.map(row)}</RowList> : <p className="font-medium">{t('today.nothing')}</p>}
      {others.length > 0 && (
        // Somebody may come on a day that was not agreed, for example to help out.
        <Disclosure title={t('today.otherHomes')} onOpen={() => setShowOthers(true)}>
          {showOthers && <ul className="-my-4 divide-y divide-sand-200">{others.map(row)}</ul>}
        </Disclosure>
      )}
    </div>
  )
}

/** The one sentence a household wants to read about a worker today. */
function useStaffLine() {
  const { t, language } = useI18n()
  const text = useWorkText()
  return (job: TodayWork): string | null => {
    const open = job.open_record
    if (open?.end_time_needed) return t('staffToday.endNeeded', { date: formatDate(open.work_date, language) })
    if (open) return t('staffToday.started', { time: text.clock(open.check_in_at) })
    if (job.records.length > 0) return t('staffToday.worked', { times: job.records.map(text.times).join(', ') })
    if (job.holiday) return t('staffToday.holiday', { title: job.holiday })
    if (job.leave === 'approved') return t('staffToday.leaveApproved')
    if (job.leave === 'pending') return t('staffToday.leavePending')
    if (job.visits.length > 0) return t('staffToday.expected', { time: formatTime(job.visits[0].start_time, language) })
    return null
  }
}

/** Employer home: who comes today and who is already here. */
export function StaffToday({ jobs }: { jobs: TodayWork[] }) {
  const { t } = useI18n()
  const line = useStaffLine()
  const rows = jobs.map((job) => ({ job, sentence: line(job) })).filter((row) => row.sentence !== null)
  // Without agreed times and without news there is nothing to say about today.
  if (rows.length === 0 && !jobs.some((job) => job.has_times)) return null
  return (
    <Section title={t('staffToday.title')}>
      {rows.length === 0 && <p className="font-medium">{t('staffToday.nobody')}</p>}
      {rows.length > 0 && <StaffRows rows={rows} />}
    </Section>
  )
}

function StaffRows({ rows }: { rows: { job: TodayWork; sentence: string | null }[] }) {
  return (
    <RowList>
      {rows.map(({ job, sentence }) => (
        <li key={job.employment_id}>
          <RowLink to={job.leave === 'pending' && !job.open_record && job.records.length === 0 ? '/employer/requests' : `/employer/workers/${job.employment_id}/days`} title={job.name}>
            {sentence}
          </RowLink>
        </li>
      ))}
    </RowList>
  )
}
