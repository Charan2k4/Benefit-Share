import { useState, type FormEvent, type ReactNode } from 'react'
import { HELP_KINDS, HELP_TIMES } from '@/assistance/options'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ManyChoices } from '@/components/ui/Choices'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { PhoneField } from '@/components/ui/PhoneField'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import type { HelpKind, HelpTime, Volunteer, VolunteerDetails } from '@/types/api'
import { splitPhone, toMobileNumber } from '@/utils/phone'
import { blankToNull, splitList } from '@/utils/validation'

interface VolunteerDetailsFormProps {
  saved: Volunteer | null
  button: string
  busy: boolean
  error: string | null
  /** Called with details that are complete. */
  onSubmit: (details: VolunteerDetails) => void
  /** Called on every change, so that "Saved." disappears. */
  onChange?: () => void
  /** Fields above and below, for example the name and the terms of a new account. */
  before?: ReactNode
  after?: ReactNode
}

/** What a volunteer can help with, where and when. */
export function VolunteerDetailsForm({ saved, button, busy, error, onSubmit, onChange, before, after }: VolunteerDetailsFormProps) {
  const { t } = useI18n()
  const { profile } = useAuth()
  const [phone, setPhone] = useState(() => splitPhone(saved?.contact_phone ?? profile?.phone))
  const [city, setCity] = useState(saved?.city ?? '')
  const [areas, setAreas] = useState(saved?.areas.join(', ') ?? '')
  const [skills, setSkills] = useState<HelpKind[]>(saved?.skills ?? [])
  const [times, setTimes] = useState<HelpTime[]>(saved?.times ?? [])
  const [about, setAbout] = useState(saved?.about ?? '')
  const [errors, setErrors] = useState<{ phone?: string; city?: string; skills?: string; times?: string }>({})

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const number = toMobileNumber(phone.code, phone.number)
    const place = city.trim()
    setErrors({
      phone: number ? undefined : t('validation.phoneInvalid'),
      city: place ? undefined : t('validation.required'),
      skills: skills.length > 0 ? undefined : t('volunteer.chooseOne'),
      times: times.length > 0 ? undefined : t('volunteer.chooseOne'),
    })
    if (!number || !place || skills.length === 0 || times.length === 0) return
    onSubmit({ contact_phone: number, city: place, areas: splitList(areas), skills, times, about: blankToNull(about) })
  }
  return (
    <form onSubmit={submit} onChange={onChange} noValidate className="space-y-5">
      {before}
      <ManyChoices
        label={t('volunteer.skills')}
        options={HELP_KINDS.map(({ kind, icon }) => ({ value: kind, icon, label: t(`helpKind.${kind}`) }))}
        value={skills}
        onChange={setSkills}
        error={errors.skills}
      />
      <TextField label={t('fields.city')} autoComplete="address-level2" maxLength={100} value={city} onChange={(event) => setCity(event.target.value)} error={errors.city} />
      <TextField label={t('volunteer.areas')} hint={t('volunteer.areasHint')} optional maxLength={1000} value={areas} onChange={(event) => setAreas(event.target.value)} />
      <ManyChoices
        label={t('volunteer.times')}
        twoColumns
        options={HELP_TIMES.map((value) => ({ value, label: t(`helpTime.${value}`) }))}
        value={times}
        onChange={setTimes}
        error={errors.times}
      />
      <PhoneField label={t('fields.phone')} hint={t('volunteer.phoneHint')} value={phone} onChange={setPhone} error={errors.phone} />
      <TextAreaField label={t('volunteer.about')} hint={t('volunteer.aboutHint')} optional maxLength={300} value={about} onChange={(event) => setAbout(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      {after}
      <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy}>
        {button}
      </Button>
    </form>
  )
}
