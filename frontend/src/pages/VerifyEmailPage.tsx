import { zodResolver } from '@hookform/resolvers/zod'
import { MailCheck } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { resendVerification } from '@/services/authService'
import { DASHBOARD_PATH } from '@/utils/roles'
import { inviteSchema } from '@/utils/validation'

/** Reads an error passed back by Supabase in the URL (query string or hash). */
function linkErrorFromUrl(location: { search: string; hash: string }): boolean {
  const query = new URLSearchParams(location.search)
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''))
  return Boolean(query.get('error') || hash.get('error') || query.get('error_description') || hash.get('error_description'))
}

/**
 * Two jobs:
 * 1. Right after sign-up: "check your inbox" with a resend option.
 * 2. As the target of the verification link: Supabase completes sign-in in
 *    the background, then the user is sent on to onboarding/dashboard.
 */
export function VerifyEmailPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()
  const location = useLocation()
  const sentTo = (location.state as { email?: string } | null)?.email ?? null
  const linkFailed = linkErrorFromUrl(location)
  const cameFromLink = new URLSearchParams(location.search).has('code')
  const [resent, setResent] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string }>({ resolver: zodResolver(inviteSchema), defaultValues: { email: sentTo ?? '' } })

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'needs-onboarding') return <Navigate to="/onboarding" replace />
  if (status === 'ready' && role) return <Navigate to={DASHBOARD_PATH[role]} replace />

  const onResend = handleSubmit(async ({ email }) => {
    try {
      await resendVerification(email)
    } finally {
      setResent(true) // identical response whether or not the account exists
    }
  })

  return (
    <AuthLayout title={t('verify.title')} footer={<Link to="/login" className="font-semibold text-brand-700 hover:underline">{t('verify.backToLogin')}</Link>}>
      <div className="space-y-5">
        {linkFailed ? (
          <Alert tone="error" title={t('verify.linkInvalidTitle')}>
            {t('verify.linkInvalid')}
          </Alert>
        ) : cameFromLink ? (
          // Verified on a different browser/device: the email is confirmed, but
          // this browser has no session yet.
          <Alert tone="success" title={t('verify.verifiedTitle')}>
            {t('verify.verifiedLogin')}
          </Alert>
        ) : (
          <div className="flex gap-4 rounded-2xl border border-sand-200 bg-white p-5">
            <MailCheck className="size-8 shrink-0 text-brand-600" aria-hidden />
            <div>
              <p className="font-semibold">{sentTo ? t('verify.sentTo', { email: sentTo }) : t('verify.checkInbox')}</p>
              <p className="mt-1 text-sm text-muted">{t('verify.instructions')}</p>
            </div>
          </div>
        )}

        <form onSubmit={onResend} noValidate className="space-y-3">
          <TextField label={t('fields.email')} type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
          {resent && <Alert tone="success">{t('verify.resent')}</Alert>}
          <Button type="submit" variant="secondary" className="w-full" loading={isSubmitting}>
            {t('verify.resend')}
          </Button>
        </form>
      </div>
    </AuthLayout>
  )
}
