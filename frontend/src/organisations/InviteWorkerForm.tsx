import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { PhoneField } from '@/components/ui/PhoneField'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import type { RosterWorker } from '@/types/api'
import { DEFAULT_COUNTRY_CODE, toMobileNumber } from '@/utils/phone'
import { blankToNull } from '@/utils/validation'

interface InviteWorkerFormProps {
  invite: (body: { name: string; phone: string; note: string | null }) => Promise<RosterWorker>
  onInvited: (worker: RosterWorker) => void
  /** More questions, and whether their answers are complete. */
  children?: ReactNode
  ready?: () => boolean
}

/**
 * Add a worker by mobile number. The answer is the same whether or not the
 * number has a BenefitShare account, and only the worker can say yes.
 */
export function InviteWorkerForm({ invite, onInvited, children, ready }: InviteWorkerFormProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState({ code: DEFAULT_COUNTRY_CODE, number: '' })
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({})
  const [invited, setInvited] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setInvited(null)
    const number = toMobileNumber(phone.code, phone.number)
    const next = {
      name: name.trim().length >= 2 ? undefined : t('validation.nameLength'),
      phone: number ? undefined : t(phone.code === '+91' ? 'phone.invalid' : 'phone.invalidOther'),
    }
    setErrors(next)
    const complete = ready?.() ?? true
    if (next.name || !number || !complete) return
    const worker = await run(() => invite({ name: name.trim(), phone: number, note: blankToNull(note) }))
    if (!worker) return
    setInvited(worker.name)
    setName('')
    setPhone({ code: phone.code, number: '' })
    setNote('')
    onInvited(worker)
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextField label={t('roster.name')} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} error={errors.name} />
      <PhoneField label={t('fields.phone')} value={phone} onChange={setPhone} error={errors.phone} />
      {children}
      <TextField label={t('roster.note')} hint={t('roster.noteHint')} optional maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      {invited && <Alert tone="success">{t('roster.invited', { name: invited })}</Alert>}
      <Button type="submit" loading={busy}>
        {t('roster.invite')}
      </Button>
    </form>
  )
}
