import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { newSlot, WEEKDAYS, weekdayName, type SlotDraft } from '@/employment/schedule'
import { cn } from '@/utils/cn'

interface ScheduleEditorProps {
  value: SlotDraft[]
  onChange: (value: SlotDraft[]) => void
  optional?: boolean
  error?: string
}

/** Tap the days, choose from–until. A second visit on the same day is a second time. */
export function ScheduleEditor({ value, onChange, optional, error }: ScheduleEditorProps) {
  const { t, language } = useI18n()
  const update = (index: number, change: Partial<SlotDraft>) => onChange(value.map((slot, i) => (i === index ? { ...slot, ...change } : slot)))
  const toggleDay = (index: number, day: number) => {
    const days = value[index].weekdays
    update(index, { weekdays: days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b) })
  }

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1.5 font-semibold text-ink">
        {t('employment.schedule')}
        {optional && <span className="ml-1 font-normal text-muted">({t('common.optional')})</span>}
      </legend>
      {value.map((slot, index) => (
        <div key={index} className="space-y-3 rounded-lg border border-sand-200 bg-white p-4">
          <div role="group" aria-label={t('schedule.days')} className="flex flex-wrap gap-2">
            {WEEKDAYS.map((day) => {
              const on = slot.weekdays.includes(day)
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  aria-label={weekdayName(day, language, 'long')}
                  onClick={() => toggleDay(index, day)}
                  className={cn(
                    'min-h-12 min-w-14 rounded-lg border px-3 font-semibold',
                    on ? 'border-brand-700 bg-brand-700 text-white' : 'border-edge bg-white text-brand-700 hover:bg-brand-50',
                  )}
                >
                  {weekdayName(day, language)}
                </button>
              )
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t('schedule.from')} type="time" value={slot.start} onChange={(event) => update(index, { start: event.target.value })} />
            <TextField label={t('schedule.until')} type="time" value={slot.end} onChange={(event) => update(index, { end: event.target.value })} />
          </div>
          {value.length > 1 && (
            <Button variant="ghost" onClick={() => onChange(value.filter((_, i) => i !== index))}>
              {t('schedule.remove')}
            </Button>
          )}
        </div>
      ))}
      <Button variant="secondary" onClick={() => onChange([...value, newSlot()])} icon={<Plus className="size-5" aria-hidden />}>
        {t('schedule.addAnother')}
      </Button>
      {error && (
        <p role="alert" className="text-sm font-medium text-danger-700">
          {error}
        </p>
      )}
    </fieldset>
  )
}
