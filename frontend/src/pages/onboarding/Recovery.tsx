/** A worker with a new number asks for the account that used the old number. */
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { PhoneField } from '@/components/ui/PhoneField'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { FormButtons } from '@/pages/onboarding/FormButtons'
import { api } from '@/services/api'
import type { RecoveryRequest } from '@/types/api'
import { DEFAULT_COUNTRY_CODE, formatPhone, toMobileNumber } from '@/utils/phone'
import { blankToNull } from '@/utils/validation'

export function RecoveryForm({ rejected, onCancel }: { rejected: RecoveryRequest | null; onCancel: () => void }) {
  const { t } = useI18n()
  const { refreshProfile } = useAuth()
  const { busy, error, run } = useSubmit()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState({ code: DEFAULT_COUNTRY_CODE, number: '' })
  const [details, setDetails] = useState('')
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({})

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const oldPhone = toMobileNumber(phone.code, phone.number)
    const next = {
      name: name.trim().length >= 2 ? undefined : t('validation.nameLength'),
      phone: oldPhone ? undefined : t('phone.invalid'),
    }
    setErrors(next)
    if (next.name || !oldPhone) return
    await run(async () => {
      await api.askForOldAccount({ full_name: name.trim(), old_phone: oldPhone, details: blankToNull(details) })
      await refreshProfile()
    })
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {rejected?.status === 'rejected' && (
        <Alert tone="warning" title={t('recovery.rejected')}>
          {rejected.decision_note}
        </Alert>
      )}
      <TextField label={t('recovery.name')} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
      <PhoneField label={t('recovery.oldPhone')} value={phone} onChange={setPhone} error={errors.phone} />
      <TextAreaField label={t('recovery.details')} hint={t('recovery.detailsHint')} optional maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons label={t('recovery.send')} busy={busy} onBack={onCancel} />
    </form>
  )
}

export function RecoveryWaiting({ recovery, onStartFresh }: { recovery: RecoveryRequest; onStartFresh: () => void }) {
  const { t } = useI18n()
  const { refreshProfile } = useAuth()
  const { busy, run } = useSubmit()
  return (
    <div className="space-y-5">
      <p className="text-lg">{t('waiting.recoveryBody', { phone: formatPhone(recovery.old_phone) })}</p>
      <p className="text-muted">{t('waiting.recoveryNext')}</p>
      <Button size="lg" className="w-full" onClick={() => void run(refreshProfile)} loading={busy}>
        {t('waiting.checkAgain')}
      </Button>
      <Button variant="secondary" className="w-full" onClick={onStartFresh} disabled={busy}>
        {t('waiting.newAccount')}
      </Button>
    </div>
  )
}
