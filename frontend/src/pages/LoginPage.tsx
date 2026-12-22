import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { AuthServiceError, resendVerification, signIn } from '@/services/authService'
import { loginSchema, type LoginValues } from '@/utils/validation'

export function LoginPage() {
  const { t } = useI18n()
  const { notice, clearNotice } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null)
  const [resent, setResent] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setError(null)
    setUnverifiedEmail(null)
    clearNotice()
    try {
      await signIn(email, password)
      // AuthContext picks up the new session, loads the profile, and the
      // PublicOnlyRoute guard redirects to the right dashboard.
    } catch (err) {
      const code = err instanceof AuthServiceError ? err.code : 'unknown'
      if (code === 'email_not_confirmed') setUnverifiedEmail(email)
      else setError(t(`authErrors.${code}`))
    }
  })

  const resend = async () => {
    if (!unverifiedEmail) return
    try {
      await resendVerification(unverifiedEmail)
    } finally {
      setResent(true) // same message either way: no account enumeration
    }
  }

  return (
    <AuthLayout
      title={t('auth.loginTitle')}
      subtitle={t('auth.loginSubtitle')}
      footer={
        <>
          {t('auth.noAccount')}{' '}
          <Link to="/register" className="font-semibold text-brand-700 underline-offset-2 hover:underline">
            {t('auth.createAccount')}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {notice === 'session_expired' && <Alert tone="warning">{t('auth.sessionExpired')}</Alert>}
        {notice === 'signed_out' && <Alert tone="success">{t('auth.signedOut')}</Alert>}
        <TextField label={t('fields.email')} type="email" autoComplete="email" inputMode="email" error={errors.email?.message} {...register('email')} />
        <TextField label={t('fields.password')} type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
        {error && <Alert tone="error">{error}</Alert>}
        {unverifiedEmail && (
          <Alert tone="warning" title={t('authErrors.email_not_confirmed')}>
            {resent ? (
              t('verify.resent')
            ) : (
              <button type="button" onClick={() => void resend()} className="font-semibold underline">
                {t('verify.resend')}
              </button>
            )}
          </Alert>
        )}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {t('auth.login')}
        </Button>
      </form>
    </AuthLayout>
  )
}
