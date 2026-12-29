import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { resendVerification } from '@/services/authService'
import { linkFailedIn } from '@/utils/authLink'
import { startPath } from '@/utils/roles'
import { emailOnlySchema, type EmailOnlyValues } from '@/utils/validation'

/**
 * Two jobs:
 * 1. Right after sign-up: "check your inbox" with a resend option.
 * 2. As the target of links in emails: Supabase completes the login in the
 *    background, then the user is sent on to onboarding or Home.
 */
export function VerifyEmailPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()
  const location = useLocation()
  const { email: sentTo = null, who } = (location.state ?? {}) as { email?: string | null; who?: string }
  const login = who ? `/login?for=${who}` : '/login'
  const linkFailed = linkFailedIn(location)
  const cameFromLink = new URLSearchParams(location.search).has('code')
  const [resent, setResent] = useState(false)
  const { register, handleSubmit, formState } = useForm<EmailOnlyValues>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: sentTo ?? '' },
  })

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'needs-onboarding') return <Navigate to="/onboarding" replace />
  if (status === 'ready' && role) return <Navigate to={startPath(role)} replace />

  const onResend = handleSubmit(async ({ email }) => {
    await resendVerification(email).catch(() => undefined)
    setResent(true) // the same answer whether or not the account exists
  })

  return (
    <AuthLayout
      title={t(cameFromLink && !linkFailed ? 'verify.verifiedTitle' : 'verify.title')}
      footer={
        <Link to={login} className="font-semibold text-brand-700 underline underline-offset-4">
          {t('verify.backToLogin')}
        </Link>
      }
    >
      {cameFromLink && !linkFailed ? (
        // Opened in a different browser than the one used to register: the email is
        // confirmed, but this browser has no session yet.
        <Alert tone="success">{t('verify.verifiedLogin')}</Alert>
      ) : (
        <div className="space-y-6">
          {linkFailed ? (
            <Alert tone="error" title={t('verify.linkInvalidTitle')}>
              {t('verify.linkInvalid')}
            </Alert>
          ) : (
            <div>
              <p className="text-lg font-semibold break-words">{sentTo ? t('verify.sentTo', { email: sentTo }) : t('verify.checkInbox')}</p>
              <p className="mt-1 text-muted">{t('verify.instructions')}</p>
            </div>
          )}
          <form onSubmit={onResend} noValidate className="space-y-3">
            <TextField label={t('fields.email')} type="email" autoComplete="email" error={formState.errors.email?.message} {...register('email')} />
            {resent && <Alert tone="success">{t('verify.resent')}</Alert>}
            <Button type="submit" variant="secondary" className="w-full" loading={formState.isSubmitting}>
              {t('verify.resend')}
            </Button>
          </form>
          {/* The same words for everybody: they do not reveal whether this email has an account. */}
          <div className="border-t border-sand-300 pt-4">
            <p className="font-semibold">{t('verify.nothing')}</p>
            <p className="mt-1 text-muted">{t('verify.nothingHint')}</p>
            <p className="flex flex-wrap gap-x-6">
              <TextLink to={login}>{t('auth.login')}</TextLink>
              <TextLink to={who ? `/forgot-password?for=${who}` : '/forgot-password'}>{t('login.forgotPassword')}</TextLink>
            </p>
          </div>
        </div>
      )}
    </AuthLayout>
  )
}
