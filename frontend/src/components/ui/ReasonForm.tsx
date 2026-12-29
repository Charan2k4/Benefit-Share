import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { blankToNull } from '@/utils/validation'

interface ReasonFormProps {
  label: string
  /** What will happen, in one sentence. */
  explain?: string
  button: string
  required?: boolean
  minLength?: number
  danger?: boolean
  busy: boolean
  error: string | null
  onSubmit: (reason: string | null) => void
  onCancel: () => void
  children?: ReactNode
}

/** Confirms an action that is hard to take back, and asks why. */
export function ReasonForm({ label, explain, button, required, minLength = 2, danger, busy, error, onSubmit, onCancel, children }: ReasonFormProps) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const tooShort = Boolean(required) && reason.trim().length < minLength
    setMissing(tooShort)
    if (!tooShort) onSubmit(blankToNull(reason))
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-l-2 border-brand-700 pl-4">
      {explain && <p>{explain}</p>}
      <TextField
        label={label}
        optional={!required}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        error={missing ? t('salary.reasonRequired') : undefined}
      />
      {children}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={busy}>
          {button}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}
