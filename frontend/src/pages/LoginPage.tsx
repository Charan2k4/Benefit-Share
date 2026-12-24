import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useLocation, useSearchParams } from 'react-router-dom'
import { PhoneCodeForm } from '@/account/PhoneCodeForm'
import { useAuthAction } from '@/account/useAuthAction'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { TextLink } from '@/components/ui/TextLink'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { resendVerification, signIn } from '@/services/authService'
import { cn } from '@/utils/cn'
import { loginSchema, type LoginValues } from '@/utils/validation'

/** The email was never confirmed: offer a new link. */
function UnconfirmedEmail({ email }: { email: string }) {
  const { t } = useI18n()
  const [sent, setSent] = useState(false)
  const resend = async () => {
    await resendVerification(email).catch(() => undefined)
    setSent(true) // the same answer either way: it does not reveal which emails exist
  }
  return (
    <Alert tone="warning" title={t('authErrors.email_not_confirmed')}>
      {sent ? (
        t('verify.resent')
      ) : (
        <button type="button" onClick={() => void resend()} className="min-h-12 font-semibold underline">
          {t('verify.resend')}
        </button>
      )}
    </Alert>
  )
}

function EmailLogin({ registerLink }: { registerLink: string }) {
  const { t } = useI18n()
  const { clearNotice } = useAuth()
  const [email, setEmail] = useState('')
  const { busy, code, error, run } = useAuthAction()
  const { register, handleSubmit, formState } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })

  const onSubmit = handleSubmit(async (values) => {
    clearNotice()
    setEmail(values.email)
    // AuthContext notices the new session and PublicOnlyRoute opens the right page.
    await run(() => signIn(values.email, values.password))
  })

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.email')} type="email" autoComplete="email" inputMode="email" error={formState.errors.email?.message} {...register('email')} />
        <TextField label={t('fields.password')} type="password" autoComplete="current-password" error={formState.errors.password?.message} {...register('password')} />
        {code === 'email_not_confirmed' ? <UnconfirmedEmail email={email} /> : error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('auth.login')}
        </Button>
      </form>
      <TextLink to="/forgot-password" className="mt-2">
        {t('login.forgotPassword')}
      </TextLink>
      <div className="mt-6 space-y-3 border-t border-sand-200 pt-6">
        <p className="font-semibold">{t('login.newHere')}</p>
        <ButtonLink to={registerLink} variant="secondary" size="lg" className="w-full">
          {t('auth.createAccount')}
        </ButtonLink>
      </div>
    </>
  )
}

/**
 * Workers: mobile number and SMS code, the same two steps for logging in and
 * for joining. Everyone else: email and password.
 */
export function LoginPage() {
  const { t } = useI18n()
  const { notice, clearNotice } = useAuth()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const withEmail = params.get('with') === 'email'
  const forOrganisation = params.get('for') === 'organisation'

  const choose = (method: 'phone' | 'email') => {
    clearNotice()
    // Keep the state: it says which page to open after the login.
    setParams({ with: method }, { replace: true, state: location.state })
  }

  const tab = (method: 'phone' | 'email', label: string) => {
    const active = (method === 'email') === withEmail
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => choose(method)}
        className={cn('min-h-12 flex-1 rounded-lg px-3 font-semibold text-muted', active && 'bg-white text-brand-800 shadow-sm')}
      >
        {label}
      </button>
    )
  }

  return (
    <AuthLayout title={t(forOrganisation ? 'login.organisationTitle' : 'login.title')}>
      <div className="space-y-6">
        {notice === 'session_expired' && <Alert tone="warning">{t('auth.sessionExpired')}</Alert>}
        {notice === 'signed_out' && <Alert tone="success">{t('auth.signedOut')}</Alert>}
        {!forOrganisation && (
          <div role="group" aria-label={t('login.how')} className="flex gap-1 rounded-xl bg-sand-200 p-1">
            {tab('phone', t('login.withPhone'))}
            {tab('email', t('login.withEmail'))}
          </div>
        )}
        {withEmail ? (
          <EmailLogin registerLink={forOrganisation ? '/register?as=organisation' : '/register'} />
        ) : (
          <>
            {/* AuthContext notices the new session and opens Home or the registration form. */}
            <PhoneCodeForm purpose="login" onVerified={clearNotice} />
            <TextLink to="/lost-number">
              {t('login.lostNumber')}
            </TextLink>
          </>
        )}
      </div>
    </AuthLayout>
  )
}
