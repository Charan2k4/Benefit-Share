import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Attendance } from '@/types/api'
import { formatDate } from '@/utils/money'
import { useWorkText } from '@/workdays/text'

/** The worker started work long ago and never said when it ended. */
export function FinishTimeForm({ record, onSaved }: { record: Attendance; onSaved: () => void }) {
  const { t, language } = useI18n()
  const text = useWorkText()
  const [time, setTime] = useState('')
  const [missing, setMissing] = useState(false)
  const { busy, error, run } = useSubmit()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setMissing(!time)
    if (time && (await run(() => api.checkOut(record.id, time)))) onSaved()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <p>{t('today.whenFinished', { date: formatDate(record.work_date, language), time: text.clock(record.check_in_at) })}</p>
      <TextField
        label={t('today.finishedAt')}
        type="time"
        value={time}
        onChange={(event) => setTime(event.target.value)}
        error={missing ? t('today.timeMissing') : undefined}
        className="max-w-48"
      />
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" size="lg" loading={busy} className="w-full sm:w-auto">
        {t('common.save')}
      </Button>
    </form>
  )
}
