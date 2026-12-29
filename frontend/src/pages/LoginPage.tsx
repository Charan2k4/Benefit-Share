import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useLocation, useSearchParams } from 'react-router-dom'
import { PhoneCodeForm } from '@/account/PhoneCodeForm'
import { useAuthAction } from '@/account/useAuthAction'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { ChoiceLink } from '@/components/ui/ChoiceLink'
import { TextField } from '@/components/ui/Field'
import { TextLink } from '@/components/ui/TextLink'
import { WhoAreYou } from '@/components/WhoAreYou'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { resendVerification, signIn } from '@/services/authService'
import { codeRequests } from '@/utils/codeRequests'
import { accountChoice, ACCOUNT_CHOICES, type AccountChoice } from '@/utils/remember'
import { loginFor } from '@/utils/roles'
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

/** Why somebody sees the login page although they did not ask for it. */
function LoginNotice() {
  const { t } = useI18n()
  const { notice } = useAuth()
  if (notice === 'session_expired') return <Alert tone="warning">{t('auth.sessionExpired')}</Alert>
  if (notice === 'signed_out') return <Alert tone="success">{t('auth.signedOut')}</Alert>
  return null
}

/** Workers: the mobile number, then the code from the SMS. Logging in and joining are the same steps. */
function PhoneLogin({ earlier }: { earlier: boolean }) {
  const { t } = useI18n()
  const { clearNotice } = useAuth()
  const [sentTo, setSentTo] = useState(() => codeRequests.pending('login'))
  return (
    <AuthLayout
      title={t(sentTo ? 'phone.codeTitle' : 'login.phoneTitle')}
      subtitle={sentTo ? undefined : t(earlier ? 'login.phoneEarlier' : 'login.phoneHint')}
      backTo={sentTo ? undefined : '/'}
    >
      <div className="space-y-5">
        {!sentTo && <LoginNotice />}
        {/* AuthContext notices the new session and opens Home or the registration form. */}
        <PhoneCodeForm purpose="login" onVerified={clearNotice} onStep={setSentTo} />
        {!sentTo && <TextLink to="/lost-number">{t('login.lostNumber')}</TextLink>}
      </div>
    </AuthLayout>
  )
}

function NewHere({ who }: { who: AccountChoice }) {
  const { t } = useI18n()
  if (who === 'operator') return <p className="mt-6 border-t border-sand-300 pt-5 text-muted">{t('login.operatorNew')}</p>
  return (
    <section className="mt-6 border-t border-sand-300 pt-5">
      <h2 className="mb-3 text-xl font-semibold">{t('login.newHere')}</h2>
      {who === 'organisation' || who === 'society' || who === 'staffing_agency' ? (
        <>
          <ChoiceLink to="/register?as=staffing_agency" title={t('register.agency')} hint={t('register.agencyHint')} />
          <ChoiceLink to="/register?as=society" title={t('register.society')} hint={t('register.societyHint')} />
        </>
      ) : (
        <ButtonLink to={`/register?as=${who}`} variant="secondary" size="lg" className="w-full">
          {t('auth.join')}
        </ButtonLink>
      )}
    </section>
  )
}

/** Employers, organisations, volunteers and the BenefitShare team: email and password. */
function EmailLogin({ who }: { who: Exclude<AccountChoice, 'worker'> }) {
  const { t } = useI18n()
  const { clearNotice } = useAuth()
  const [email, setEmail] = useState('')
  const { busy, code, error, run } = useAuthAction()
  const { register, handleSubmit, formState } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })
  const words = who === 'society' || who === 'staffing_agency' ? 'organisation' : who

  const onSubmit = handleSubmit(async (values) => {
    clearNotice()
    setEmail(values.email)
    // AuthContext notices the new session and PublicOnlyRoute opens the right page.
    await run(() => signIn(values.email, values.password))
  })

  return (
    <AuthLayout title={t(`login.${words}.title`)} subtitle={t(`login.${words}.hint`)} backTo="/">
      <div className="space-y-5">
        <LoginNotice />
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <TextField label={t('fields.email')} type="email" autoComplete="email" inputMode="email" error={formState.errors.email?.message} {...register('email')} />
          <TextField label={t('fields.password')} type="password" autoComplete="current-password" error={formState.errors.password?.message} {...register('password')} />
          {code === 'email_not_confirmed' ? <UnconfirmedEmail email={email} /> : error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" size="lg" className="w-full" loading={busy}>
            {t('auth.login')}
          </Button>
        </form>
      </div>
      <TextLink to={`/forgot-password?for=${who}`} className="mt-2">
        {t('login.forgotPassword')}
      </TextLink>
      <NewHere who={who} />
    </AuthLayout>
  )
}

/** /login without an answer to "Who are you?", for example after opening an old bookmark. */
function ChooseLogin() {
  const { t } = useI18n()
  return (
    <AuthLayout title={t('landing.who')} subtitle={t('landing.how')}>
      <div className="space-y-5">
        <LoginNotice />
        <WhoAreYou />
      </div>
    </AuthLayout>
  )
}

/**
 * The answer on the first page (?for=) decides how somebody logs in: workers
 * with a mobile number and an SMS code, everybody else with an email and a
 * password. The role itself always comes from the server.
 */
export function LoginPage() {
  const { notice } = useAuth()
  const [params] = useSearchParams()
  const from = (useLocation().state as { from?: unknown } | null)?.from
  const asked = ACCOUNT_CHOICES.find((choice) => choice === params.get('for'))
  // Somebody who was logged out, or came from a link into the app, is not asked again.
  const who = asked ?? loginFor(from) ?? (notice ? (accountChoice.read() as AccountChoice | null) : null)
  const withPhone = params.get('with') === 'phone' // accounts of households from the time when they joined with a number

  // Somebody new is not asked "Who are you?" a second time after the code.
  useEffect(() => {
    if (asked) accountChoice.save(asked)
  }, [asked])

  if (who === 'worker' || withPhone) return <PhoneLogin earlier={who !== 'worker'} />
  if (who) return <EmailLogin key={who} who={who} />
  return <ChooseLogin />
}
