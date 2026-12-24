import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import type { StaffDraft } from '@/society/staff'

/** The job of somebody who works for the society. There is no field for wages on purpose. */
export function StaffFields({ value, onChange, missing }: { value: StaffDraft; onChange: (value: StaffDraft) => void; missing: boolean }) {
  const { t } = useI18n()
  const set = (part: Partial<StaffDraft>) => onChange({ ...value, ...part })
  return (
    <>
      <TextField
        label={t('staff.job')}
        hint={t('staff.jobHint')}
        maxLength={100}
        value={value.job}
        onChange={(e) => set({ job: e.target.value })}
        error={missing ? t('validation.required') : undefined}
      />
      <TextField label={t('staff.times')} hint={t('staff.timesHint')} optional maxLength={300} value={value.times} onChange={(e) => set({ times: e.target.value })} />
      <TextField label={t('employment.startDate')} type="date" optional value={value.start} onChange={(e) => set({ start: e.target.value })} />
    </>
  )
}
