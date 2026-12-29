/** Getting back in: a new password, or a login link for people who lost their number. */
import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useSearchParams } from 'react-router-dom'
import { useAuthAction } from '@/account/useAuthAction'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Section } from '@/components/ui/Section'
import { TextField } from '@/components/ui/Field'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { sendLoginLink, sendPasswordReset, setNewPassword } from '@/services/authService'
import { ACCOUNT_CHOICES } from '@/utils/remember'
import { dashboardPath } from '@/utils/roles'
import { emailOnlySchema, newPasswordSchema, type EmailOnlyValues, type NewPasswordValues } from '@/utils/validation'

/** One email field and a button. The answer never reveals whether the email has an account. */
function EmailLinkForm({ send, button }: { send: (email: string) => Promise<void>; button: string }) {
  const { t } = useI18n()
  const [sentTo, setSentTo] = useState<string | null>(null)
  const { busy, error, run } = useAuthAction()
  const { register, handleSubmit, formState } = useForm<EmailOnlyValues>({ resolver: zodResolver(emailOnlySchema) })
  const onSubmit = handleSubmit(async ({ email }) => {
    if (await run(() => send(email))) setSentTo(email)
  })

  if (sentTo) {
    return (
      <Alert tone="success" title={t('help.linkSent', { email: sentTo })}>
        {t('help.sameDevice')}
      </Alert>
    )
  }
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <TextField label={t('fields.email')} type="email" autoComplete="email" inputMode="email" error={formState.errors.email?.message} {...register('email')} />
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {button}
      </Button>
    </form>
  )
}

/** /forgot-password?for=employer: for everybody who logs in with an email. */
export function ForgotPasswordPage() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const who = ACCOUNT_CHOICES.find((choice) => choice === params.get('for'))
  return (
    <AuthLayout title={t('help.forgotTitle')} subtitle={t('help.forgotHint')} backTo={who ? `/login?for=${who}` : '/login'}>
      <EmailLinkForm send={sendPasswordReset} button={t('help.sendLink')} />
      {who !== 'operator' && (
        <div className="mt-8 border-t border-sand-300 pt-4">
          <p className="font-semibold">{t('help.earlierPhone')}</p>
          <p className="mt-1 text-muted">{t('help.earlierPhoneHint')}</p>
          <TextLink to="/login?with=phone">{t('login.withPhone')}</TextLink>
        </div>
      )}
    </AuthLayout>
  )
}

/** The worker cannot receive SMS on the old number any more. */
export function LostNumberPage() {
  const { t } = useI18n()
  return (
    <AuthLayout title={t('help.lostTitle')} subtitle={t('help.lostHint')} backTo="/login?for=worker">
      <div className="space-y-8">
        <Section title={t('help.lostWithEmail')} description={t('help.lostWithEmailHint')}>
          <EmailLinkForm send={sendLoginLink} button={t('help.sendLoginLink')} />
        </Section>
        <Section title={t('help.lostNoEmail')} description={t('help.lostNoEmailHint')}>
          <ButtonLink to="/login?for=worker" variant="secondary" size="lg" className="w-full">
            {t('help.useNewNumber')}
          </ButtonLink>
        </Section>
      </div>
    </AuthLayout>
  )
}

/** Opened from the link in the "forgot password" email, or from the profile page. */
export function ResetPasswordPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAuthAction()
  const { register, handleSubmit, formState } = useForm<NewPasswordValues>({ resolver: zodResolver(newPasswordSchema) })
  const onSubmit = handleSubmit(async ({ password }) => {
    if (await run(() => setNewPassword(password))) setSaved(true)
  })

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'signed-out' || status === 'unconfigured') {
    return (
      <AuthLayout title={t('verify.linkInvalidTitle')} backTo="/login">
        <div className="space-y-4">
          <p>{t('help.resetLinkInvalid')}</p>
          <ButtonLink to="/forgot-password" size="lg" className="w-full">
            {t('help.sendLink')}
          </ButtonLink>
        </div>
      </AuthLayout>
    )
  }
  if (saved) {
    return (
      <AuthLayout title={t('help.passwordSaved')}>
        <ButtonLink to={role ? dashboardPath(role) : '/onboarding'} size="lg" className="w-full">
          {t('onboarding.finish')}
        </ButtonLink>
      </AuthLayout>
    )
  }
  return (
    <AuthLayout title={t('help.newPasswordTitle')}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField
          label={t('help.newPassword')}
          type="password"
          autoComplete="new-password"
          hint={t('fields.passwordHint')}
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <TextField
          label={t('fields.confirmPassword')}
          type="password"
          autoComplete="new-password"
          error={formState.errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('common.save')}
        </Button>
      </form>
    </AuthLayout>
  )
}
