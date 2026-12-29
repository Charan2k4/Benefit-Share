import { zodResolver } from '@hookform/resolvers/zod'
import { HandHelping, House, UserRound, UsersRound, Building2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuthAction } from '@/account/useAuthAction'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ChoiceLink } from '@/components/ui/ChoiceLink'
import { TextField } from '@/components/ui/Field'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { signUp } from '@/services/authService'
import { registerSchema, type RegisterValues } from '@/utils/validation'

/** Workers join with their mobile number, societies and office helpers with an invitation. */
type EmailAccount = 'employer' | 'volunteer' | 'staffing_agency'

const EMAIL_ACCOUNTS: EmailAccount[] = ['employer', 'volunteer', 'staffing_agency']
const BACK: Record<EmailAccount, string> = { employer: '/login?for=employer', volunteer: '/volunteer', staffing_agency: '/login?for=organisation' }
const icon = 'size-7'

function HaveAccount({ who }: { who?: string }) {
  const { t } = useI18n()
  return (
    <p className="mt-6 flex flex-wrap items-center gap-x-2 text-muted">
      {t('auth.haveAccount')} <TextLink to={who ? `/login?for=${who}` : '/login'}>{t('auth.login')}</TextLink>
    </p>
  )
}

/** Who is the account for? */
function ChooseAccount() {
  const { t } = useI18n()
  return (
    <AuthLayout title={t('register.chooseTitle')} subtitle={t('register.chooseHint')} backTo="/">
      <ChoiceLink to="/login?for=worker" icon={<UserRound className={icon} aria-hidden />} title={t('landing.worker')} hint={t('register.workerHint')} />
      <ChoiceLink to="/register?as=employer" icon={<House className={icon} aria-hidden />} title={t('landing.employer')} hint={t('register.employerHint')} />
      <ChoiceLink to="/register?as=staffing_agency" icon={<UsersRound className={icon} aria-hidden />} title={t('register.agency')} hint={t('register.agencyHint')} />
      <ChoiceLink to="/register?as=society" icon={<Building2 className={icon} aria-hidden />} title={t('register.society')} hint={t('register.societyHint')} />
      <ChoiceLink to="/volunteer" icon={<HandHelping className={icon} aria-hidden />} title={t('landing.volunteer')} hint={t('register.volunteerHint')} />
      <HaveAccount />
    </AuthLayout>
  )
}

/** Societies cannot join on their own: a wrong administrator would see who works in every home. */
export function SocietyByInvitation() {
  const { t } = useI18n()
  return (
    <ol className="list-decimal space-y-3 pl-6">
      <li>{t('register.society.step1')}</li>
      <li>{t('register.society.step2')}</li>
      <li>{t('register.society.step3')}</li>
    </ol>
  )
}

function SocietyPage() {
  const { t } = useI18n()
  return (
    <AuthLayout title={t('register.society')} subtitle={t('register.society.why')} backTo="/login?for=organisation">
      <SocietyByInvitation />
      <Alert className="mt-6" title={t('register.haveInvitation')}>
        {t('register.haveInvitationHint')}
      </Alert>
      <p className="mt-6">{t('register.society.helper')}</p>
      <HaveAccount who="organisation" />
    </AuthLayout>
  )
}

/** Step 1 of an email account. Step 2 is the link in the email, step 3 the details. */
function EmailAccountForm({ accountType }: { accountType: EmailAccount }) {
  const { t, language } = useI18n()
  const navigate = useNavigate()
  const { busy, error, run } = useAuthAction()
  const { register, handleSubmit, formState } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) })
  const errors = formState.errors

  const onSubmit = handleSubmit(async (values) => {
    const sent = await run(() =>
      signUp({ email: values.email, password: values.password, fullName: values.fullName, preferredLanguage: language, requestedAccountType: accountType }),
    )
    if (sent) navigate('/verify-email', { state: { email: values.email, who: accountType } })
  })

  return (
    <AuthLayout title={t(`register.${accountType}.title`)} subtitle={t(`register.${accountType}.next`)} backTo={BACK[accountType]}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.yourName')} autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
        <TextField label={t('fields.email')} type="email" autoComplete="email" inputMode="email" error={errors.email?.message} {...register('email')} />
        <TextField
          label={t('fields.password')}
          type="password"
          autoComplete="new-password"
          hint={t('fields.passwordHint')}
          error={errors.password?.message}
          {...register('password')}
        />
        <TextField label={t('fields.confirmPassword')} type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register('confirmPassword')} />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('auth.join')}
        </Button>
      </form>
      <HaveAccount who={accountType === 'staffing_agency' ? 'organisation' : accountType} />
    </AuthLayout>
  )
}

export function RegisterPage() {
  const [params] = useSearchParams()
  const as = params.get('as')
  const accountType = EMAIL_ACCOUNTS.find((type) => type === as)
  // The key gives each account type a fresh form.
  if (accountType) return <EmailAccountForm key={accountType} accountType={accountType} />
  return as === 'society' ? <SocietyPage /> : <ChooseAccount />
}
