import { useEffect, useState, type FormEvent } from 'react'
import { useAuthAction } from '@/account/useAuthAction'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import { TextField } from '@/components/ui/Field'
import { PhoneField } from '@/components/ui/PhoneField'
import { useI18n } from '@/contexts/I18nContext'
import { sendPhoneCode, startPhoneChange, verifyPhoneChange, verifyPhoneCode } from '@/services/authService'
import { codeRequests } from '@/utils/codeRequests'
import { formatPhone, splitPhone, toMobileNumber } from '@/utils/phone'

const CODE_LENGTH = 6

interface PhoneCodeFormProps {
  /** "login": log in or join. "change": a signed-in user confirms or changes a number. */
  purpose: 'login' | 'change'
  initialPhone?: string | null
  /** Called after Supabase accepted the code. */
  onVerified: () => void | Promise<void>
  onCancel?: () => void
  /** Tells the page when the code step opens (the number) or closes (null), so that it can change its title. */
  onStep?: (sentTo: string | null) => void
}

/** After this many wrong codes in a row we explain what else to do. */
const MANY_WRONG_CODES = 3

/**
 * Step 1: the mobile number. Step 2: the code from the SMS. The number counts
 * as the user's own only after Supabase accepted the code.
 */
export function PhoneCodeForm({ purpose, initialPhone, onVerified, onCancel, onStep }: PhoneCodeFormProps) {
  const { t } = useI18n()
  const [value, setValue] = useState(() => splitPhone(codeRequests.pending(purpose) ?? initialPhone))
  const [sentTo, setSentTo] = useState<string | null>(() => codeRequests.pending(purpose))
  const [numberError, setNumberError] = useState<string>()
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string>()
  const [sentAgain, setSentAgain] = useState(false)
  const [wait, setWait] = useState(() => (sentTo ? codeRequests.waitSeconds(sentTo) : 0))
  const [failed, setFailed] = useState(0)
  const { busy, error, code: errorCode, clear, run } = useAuthAction()

  useEffect(() => onStep?.(sentTo), [sentTo, onStep])

  useEffect(() => {
    if (!sentTo) return
    const timer = setInterval(() => setWait(codeRequests.waitSeconds(sentTo)), 1000)
    return () => clearInterval(timer)
  }, [sentTo])

  const send = async (phone: string): Promise<boolean> => {
    if (codeRequests.tooMany(phone)) {
      setNumberError(t('phone.tooMany'))
      return false
    }
    // A code sent moments ago is still good: go to the code step instead of sending twice.
    if (codeRequests.waitSeconds(phone) === 0) {
      if (!(await run(() => (purpose === 'login' ? sendPhoneCode(phone) : startPhoneChange(phone))))) return false
      codeRequests.recordSent(purpose, phone)
    }
    setWait(codeRequests.waitSeconds(phone))
    return true
  }

  const submitNumber = async (event: FormEvent) => {
    event.preventDefault()
    clear()
    const phone = toMobileNumber(value.code, value.number)
    setNumberError(phone ? undefined : t(value.code === '+91' ? 'phone.invalid' : 'phone.invalidOther'))
    if (!phone || !(await send(phone))) return
    setCode('')
    setSentTo(phone)
  }

  const submitCode = async (entered: string) => {
    if (!sentTo || busy) return
    if (entered.length !== CODE_LENGTH) {
      setCodeError(t('phone.codeInvalid'))
      return
    }
    setCodeError(undefined)
    setSentAgain(false)
    if (!(await run(() => (purpose === 'login' ? verifyPhoneCode(sentTo, entered) : verifyPhoneChange(sentTo, entered))))) {
      setFailed((count) => count + 1)
      return
    }
    codeRequests.clear()
    await onVerified()
  }

  const typeCode = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH)
    setCode(digits)
    setCodeError(undefined)
    // Less to tap: the last digit (or the phone's own auto-fill) continues by itself.
    if (digits.length === CODE_LENGTH && digits !== code) void submitCode(digits)
  }

  const resend = async () => {
    if (!sentTo) return
    setSentAgain(false)
    if (!(await send(sentTo))) return
    setSentAgain(true)
    setFailed(0)
    setCode('')
  }

  const useOtherNumber = () => {
    codeRequests.close()
    clear()
    setNumberError(undefined)
    setCodeError(undefined)
    setSentTo(null)
  }

  if (!sentTo) {
    return (
      <form onSubmit={submitNumber} noValidate className="space-y-5">
        <PhoneField label={t(purpose === 'login' ? 'phone.label' : 'phone.newLabel')} hint={purpose === 'login' ? undefined : t('phone.hint')} error={numberError} value={value} onChange={setValue} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" className="w-full sm:w-auto sm:flex-1" loading={busy}>
            {t(purpose === 'login' ? 'login.withPhone' : 'phone.sendCode')}
          </Button>
          {onCancel && (
            <Button variant="secondary" size="lg" className="w-full sm:w-auto" onClick={onCancel} disabled={busy}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
      </form>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submitCode(code)
      }}
      noValidate
      className="space-y-5"
    >
      <p>
        {t('phone.codeSent')} <strong className="whitespace-nowrap">{formatPhone(sentTo)}</strong>
      </p>
      <TextField
        label={t('phone.codeLabel')}
        hint={t('phone.codeHint')}
        value={code}
        onChange={(event) => typeCode(event.target.value)}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        maxLength={CODE_LENGTH}
        error={codeError}
        className="min-h-16 text-center text-3xl font-semibold tracking-[0.4em]"
      />
      {error && <Alert tone="error">{error}</Alert>}
      {errorCode === 'code_wrong' && failed >= MANY_WRONG_CODES && (
        <Alert tone="warning" title={t('phone.manyWrong')}>
          {t('phone.manyWrongHint')}
        </Alert>
      )}
      {numberError && <Alert tone="warning">{numberError}</Alert>}
      {sentAgain && !error && <Alert tone="success">{t('phone.resent')}</Alert>}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {t('phone.confirm')}
      </Button>
      <div className="flex flex-col items-start gap-1">
        {wait > 0 ? (
          <p className="flex min-h-12 items-center text-muted">{t('phone.resendIn', { seconds: wait })}</p>
        ) : (
          <button type="button" onClick={() => void resend()} disabled={busy} className="min-h-12 font-semibold text-brand-700 underline underline-offset-4">
            {t('phone.resend')}
          </button>
        )}
        <button type="button" onClick={useOtherNumber} disabled={busy} className="min-h-12 font-semibold text-brand-700 underline underline-offset-4">
          {t('phone.changeNumber')}
        </button>
      </div>
      <Disclosure title={t('phone.notArrived')}>
        <ul className="list-disc space-y-2 pl-6">
          <li>{t('phone.notArrived1')}</li>
          <li>{t('phone.notArrived2')}</li>
          <li>{t('phone.notArrived3')}</li>
        </ul>
      </Disclosure>
    </form>
  )
}
