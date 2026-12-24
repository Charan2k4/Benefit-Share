import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, Building2, House, UserRound, UsersRound } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuthAction } from '@/account/useAuthAction'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ChoiceLink } from '@/components/ui/ChoiceLink'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { signUp } from '@/services/authService'
import type { OrganisationKind } from '@/types/api'
import { registerSchema, type RegisterValues } from '@/utils/validation'

/** Volunteers get a household account: it needs no approval, and everything in it is optional. */
type EmailAccount = 'employer' | 'volunteer' | OrganisationKind

const EMAIL_ACCOUNTS: EmailAccount[] = ['employer', 'volunteer', 'society', 'staffing_agency']
const BACK: Partial<Record<EmailAccount, string>> = { employer: '/register', volunteer: '/volunteer' }
const icon = 'size-8'

/** Who is the account for? Workers join with their mobile number instead. */
function ChooseAccount({ onlyOrganisations }: { onlyOrganisations: boolean }) {
  const { t } = useI18n()
  return (
    <AuthLayout
      title={t('register.chooseTitle')}
      footer={
        <>
          {t('auth.haveAccount')}{' '}
          <Link to="/login?with=email" className="font-semibold text-brand-700 underline underline-offset-4">
            {t('auth.login')}
          </Link>
        </>
      }
    >
      <div className="space-y-4">
        {!onlyOrganisations && (
          <>
            <ChoiceLink to="/login?with=phone" icon={<UserRound className={icon} aria-hidden />} title={t('landing.worker')} hint={t('landing.workerHint')} />
            <ChoiceLink to="/register?as=employer" icon={<House className={icon} aria-hidden />} title={t('landing.employer')} hint={t('register.employerHint')} />
          </>
        )}
        <ChoiceLink to="/register?as=society" icon={<Building2 className={icon} aria-hidden />} title={t('register.society')} hint={t('register.societyHint')} />
        <ChoiceLink
          to="/register?as=staffing_agency"
          icon={<UsersRound className={icon} aria-hidden />}
          title={t('register.agency')}
          hint={t('register.agencyHint')}
        />
      </div>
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
      signUp({
        email: values.email,
        password: values.password,
        fullName: values.fullName,
        preferredLanguage: language,
        requestedAccountType: accountType === 'volunteer' ? 'employer' : accountType,
      }),
    )
    if (sent) navigate('/verify-email', { state: { email: values.email } })
  })

  return (
    <AuthLayout title={t(`register.${accountType}.title`)} subtitle={t(`register.${accountType}.next`)}>
      <Link
        to={BACK[accountType] ?? '/register?as=organisation'}
        className="-mt-2 mb-3 inline-flex min-h-12 items-center gap-1.5 font-semibold text-brand-700"
      >
        <ArrowLeft className="size-5" aria-hidden />
        {t('common.back')}
      </Link>
      {accountType === 'society' && (
        <Alert className="mb-5" title={t('register.haveInvitation')}>
          {t('register.haveInvitationHint')}
        </Alert>
      )}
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
          {t('auth.createAccount')}
        </Button>
      </form>
    </AuthLayout>
  )
}

export function RegisterPage() {
  const [params] = useSearchParams()
  const as = params.get('as')
  const accountType = EMAIL_ACCOUNTS.find((type) => type === as)
  // The key gives each account type a fresh form.
  return accountType ? <EmailAccountForm key={accountType} accountType={accountType} /> : <ChooseAccount onlyOrganisations={as === 'organisation'} />
}
