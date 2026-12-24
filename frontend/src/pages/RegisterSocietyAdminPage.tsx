import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuthAction } from '@/account/useAuthAction'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { FullPageSpinner, Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { api } from '@/services/api'
import { signUp } from '@/services/authService'
import type { InvitationCheck } from '@/types/api'
import { inviteStorage } from '@/utils/inviteStorage'
import { DASHBOARD_PATH } from '@/utils/roles'
import { newPasswordSchema, type NewPasswordValues } from '@/utils/validation'

/** /register/society?token=...  The link a society administrator receives. */
export function RegisterSocietyAdminPage() {
  const { t, language } = useI18n()
  const { status, role } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [invitation, setInvitation] = useState<InvitationCheck | null>(null)
  const [checkState, setCheckState] = useState<'checking' | 'valid' | 'invalid'>(token ? 'checking' : 'invalid')
  const { busy, error, run } = useAuthAction()
  const { register, handleSubmit, formState } = useForm<NewPasswordValues>({ resolver: zodResolver(newPasswordSchema) })

  useEffect(() => {
    if (!token) return
    let active = true
    api
      .checkInvitation(token)
      .then((result) => {
        if (!active) return
        // Kept until the email is confirmed: that link opens a new tab.
        inviteStorage.save(token)
        setInvitation(result)
        setCheckState('valid')
      })
      .catch(() => active && setCheckState('invalid'))
    return () => {
      active = false
    }
  }, [token])

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'ready' && role) return <Navigate to={DASHBOARD_PATH[role]} replace />
  if (status === 'needs-onboarding' && checkState === 'valid') return <Navigate to="/onboarding" replace />

  const onSubmit = handleSubmit(async ({ password }) => {
    if (!invitation) return
    const email = invitation.invited_email
    const sent = await run(() =>
      signUp({ email, password, fullName: '', preferredLanguage: language, requestedAccountType: 'society_admin' }),
    )
    if (sent) navigate('/verify-email', { state: { email } })
  })

  return (
    <AuthLayout title={t('society.registerTitle')} subtitle={checkState === 'valid' ? t('society.registerSubtitle') : undefined}>
      {checkState === 'checking' && <Spinner label={t('society.checkingInvite')} />}
      {checkState === 'invalid' && (
        <Alert tone="error" title={t('society.inviteInvalidTitle')}>
          {t('society.inviteInvalid')}
        </Alert>
      )}
      {checkState === 'valid' && invitation && (
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <Alert title={invitation.society_name}>{t('society.invitedAs')}</Alert>
          <TextField label={t('fields.email')} value={invitation.invited_email} readOnly disabled hint={t('society.emailFixed')} />
          <TextField
            label={t('fields.password')}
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
            {t('auth.createAccount')}
          </Button>
          <p className="text-center text-muted">
            {t('society.haveAccount')}{' '}
            <Link to="/login?with=email" className="font-semibold text-brand-700 underline underline-offset-4">
              {t('auth.login')}
            </Link>
          </p>
        </form>
      )}
    </AuthLayout>
  )
}
