/** What an employer has to answer about working days: leave requests and finished work. */
import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Leave, WaitingAttendance } from '@/types/api'
import { formatDays, formatWeekday } from '@/utils/money'
import { ConfirmAll } from '@/workdays/ConfirmAll'
import { RecordRow } from '@/workdays/RecordRow'

function LeaveRequestRow({ leave, onAnswered }: { leave: Leave; onAnswered: () => void }) {
  const { t, language } = useI18n()
  const [refusing, setRefusing] = useState(false)
  const { busy, error, setError, run } = useSubmit()
  const answer = async (approve: boolean, note: string | null = null) => {
    if (await run(() => api.answerLeave(leave.id, approve, note))) onAnswered()
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{leave.name}</p>
        <p>{formatDays(leave.start_date, leave.end_date, language)}</p>
        {leave.reason_kind && <p className="text-muted">{t(`leave.kind.${leave.reason_kind}`)}</p>}
        {leave.reason && <p className="text-muted">{t('record.theirNote', { note: leave.reason })}</p>}
      </div>
      {refusing ? (
        <ReasonForm
          label={t('leave.note')}
          button={t('leave.reject')}
          danger
          busy={busy}
          error={error}
          onSubmit={(note) => void answer(false, note)}
          onCancel={() => {
            setRefusing(false)
            setError(null)
          }}
        />
      ) : (
        <>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void answer(true)} loading={busy}>
              {t('leave.approve')}
            </Button>
            <Button variant="secondary" onClick={() => setRefusing(true)} disabled={busy}>
              {t('leave.reject')}
            </Button>
          </div>
        </>
      )}
    </li>
  )
}

export function LeaveRequests({ leaves, onAnswered }: { leaves: Leave[]; onAnswered: () => void }) {
  const { t } = useI18n()
  if (leaves.length === 0) return null
  return (
    <Section title={t('leave.requests')}>
      <RowList>
        {leaves.map((leave) => (
          <LeaveRequestRow key={leave.id} leave={leave} onAnswered={onAnswered} />
        ))}
      </RowList>
    </Section>
  )
}

export function WaitingDays({ groups, onAnswered }: { groups: WaitingAttendance[]; onAnswered: () => void }) {
  const { t, language } = useI18n()
  if (groups.length === 0) return null
  return (
    <Section title={t('requests.attendance')} description={t('days.noSalaryChange')}>
      {groups.map((group) => (
        <div key={group.employment_id} className="space-y-3">
          <h3 className="text-lg font-semibold">{group.worker_name}</h3>
          <RowList>
            {group.records.map((record) => (
              <li key={record.id} className="space-y-1 py-4">
                <p className="text-muted">{formatWeekday(record.work_date, language)}</p>
                <RecordRow record={record} viewer="employer" onChanged={onAnswered} />
              </li>
            ))}
          </RowList>
          <ConfirmAll records={group.records} onConfirmed={onAnswered} />
        </div>
      ))}
    </Section>
  )
}
