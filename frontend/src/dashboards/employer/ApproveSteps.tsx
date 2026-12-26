/** Approving a worker in three steps: the work, the salary, and one look at everything. */
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { newSlot, readSlots, slotText, type SlotDraft } from '@/employment/schedule'
import { ScheduleEditor } from '@/employment/ScheduleEditor'
import { Detail } from '@/employment/ui'
import { useDraft } from '@/hooks/useDraft'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { ConnectionRequest, EmploymentDetail } from '@/types/api'
import { formatDate, formatMoney, parseAmount, todayIso } from '@/utils/money'

interface Typed {
  step: number
  work: string
  start: string
  times: SlotDraft[]
  payDay: string
  salary: string
}

const STEPS = 3

export function ApproveSteps({ request, onDone, onCancel }: { request: ConnectionRequest; onDone: (employment: EmploymentDetail) => void; onCancel: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, setError, run } = useSubmit()
  const { suggested, worker } = request
  const { value: form, update, clear, restored } = useDraft<Typed>(`approve-${request.id}`, () => ({
    step: 1,
    work: suggested?.work_description ?? '',
    start: suggested?.start_date ?? todayIso(),
    times: [newSlot()],
    payDay: '',
    salary: '',
  }))
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})

  const schedule = readSlots(form.times)
  const day = form.payDay.trim() === '' ? null : Number(form.payDay)
  const amount = parseAmount(form.salary)

  const go = (step: number) => {
    setErrors({})
    setError(null)
    update({ step })
  }
  /** Moves on when nothing is missing on this step. */
  const next = (found: Record<string, string | undefined>) => {
    setErrors(found)
    if (!Object.values(found).some(Boolean)) go(form.step + 1)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (form.step === 1) {
      return next({
        work: form.work.trim().length >= 2 ? undefined : t('validation.required'),
        start: form.start ? undefined : t('salary.dateRequired'),
        times: schedule && 'error' in schedule ? t(schedule.error) : undefined,
      })
    }
    if (form.step === 2) {
      return next({
        salary: form.salary.trim() === '' || amount ? undefined : t('salary.invalidAmount'),
        payDay: day === null || (Number.isInteger(day) && day >= 1 && day <= 31) ? undefined : t('employment.paymentDayInvalid'),
      })
    }
    if (schedule && 'error' in schedule) return go(1)
    const employment = await run(() =>
      api.approveRequest(request.id, {
        work_description: form.work.trim(),
        start_date: form.start,
        schedule,
        payment_day: day,
        monthly_salary: amount,
        confirm_details: true,
      }),
    )
    if (!employment) return
    clear()
    onDone(employment)
  }
  const cancel = () => {
    clear()
    onCancel()
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate aria-label={t(`requests.step${form.step as 1 | 2 | 3}`)} className="space-y-4 border-l-2 border-brand-700 pl-4">
      <div>
        <p className="text-sm text-muted">{t('ending.step', { step: form.step, total: STEPS })}</p>
        <h3 className="text-lg font-semibold">{t(`requests.step${form.step as 1 | 2 | 3}`)}</h3>
        {restored && form.step < STEPS && <p className="text-sm font-medium text-terracotta-800">{t('draft.restored')}</p>}
      </div>

      {form.step === 1 && (
        <>
          <TextField label={t('employment.work')} hint={t('fields.aboutWorkHint')} maxLength={300} value={form.work} onChange={(event) => update({ work: event.target.value })} error={errors.work} />
          <TextField label={t('employment.startDate')} type="date" value={form.start} onChange={(event) => update({ start: event.target.value })} error={errors.start} />
          <div className="space-y-2">
            <ScheduleEditor value={form.times} onChange={(times) => update({ times })} optional error={errors.times} />
            {suggested?.work_schedule && <p className="text-sm text-muted">{t('schedule.agencyNote', { text: suggested.work_schedule })}</p>}
          </div>
        </>
      )}

      {form.step === 2 && (
        <>
          <TextField
            label={t('salary.monthlyAmount')}
            hint={t('requests.monthlySalaryHint')}
            optional
            inputMode="decimal"
            value={form.salary}
            onChange={(event) => update({ salary: event.target.value })}
            error={errors.salary}
          />
          <TextField label={t('employment.paymentDay')} optional inputMode="numeric" value={form.payDay} onChange={(event) => update({ payDay: event.target.value })} error={errors.payDay} />
        </>
      )}

      {form.step === STEPS && (
        <>
          <dl className="space-y-3">
            <Detail label={t('letter.worker')}>{worker?.full_name}</Detail>
            <Detail label={t('employment.work')}>{form.work}</Detail>
            <Detail label={t('employment.startDate')}>{formatDate(form.start, language)}</Detail>
            <Detail label={t('employment.schedule')}>
              {schedule && 'slots' in schedule
                ? schedule.slots.map((slot) => (
                    <span key={slotText(slot, 'en', '')} className="block">
                      {slotText(slot, language, t('schedule.everyDay'))}
                    </span>
                  ))
                : t('employment.notSet')}
            </Detail>
            <Detail label={t('employment.salary')}>{amount ? formatMoney(amount, language) : t('employment.notSet')}</Detail>
            <Detail label={t('employment.salaryDay')}>{day ? t('employment.paymentDayValue', { day }) : t('employment.notSet')}</Detail>
          </dl>
          <p>{t('requests.approveMeans')}</p>
        </>
      )}

      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t(form.step === STEPS ? 'requests.approve' : 'ending.next')}
        </Button>
        {form.step > 1 && (
          <Button variant="secondary" onClick={() => go(form.step - 1)} disabled={busy}>
            {t('common.back')}
          </Button>
        )}
        <Button variant={form.step > 1 ? 'ghost' : 'secondary'} onClick={cancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}
