import { zodResolver } from '@hookform/resolvers/zod'
import { Building2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { SelectField, TextField } from '@/components/ui/Field'
import { FullPageSpinner, Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { languageOptions } from '@/i18n/languages'
import { AuthLayout } from '@/layouts/AuthLayout'
import { api } from '@/services/api'
import { AuthServiceError, signUp } from '@/services/authService'
import type { InvitationCheck } from '@/types/api'
import { inviteStorage } from '@/utils/inviteStorage'
import { DASHBOARD_PATH } from '@/utils/roles'
import { blankToNull, normalizePhone, societyAdminRegisterSchema, type SocietyAdminRegisterValues } from '@/utils/validation'

/** /register/society?token=...  Invitation-only registration for society administrators. */
export function RegisterSocietyAdminPage() {
  const { t, language } = useI18n()
  const { status, role } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [invitation, setInvitation] = useState<InvitationCheck | null>(null)
  const [checkState, setCheckState] = useState<'checking' | 'valid' | 'invalid'>(token ? 'checking' : 'invalid')
  const [error, setError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SocietyAdminRegisterValues>({
    resolver: zodResolver(societyAdminRegisterSchema),
    defaultValues: { preferredLanguage: language, phone: '' },
  })

  useEffect(() => {
    if (!token) return
    let active = true
    api
      .checkInvitation(token)
      .then((result) => {
        if (!active) return
        setInvitation(result)
        setCheckState('valid')
      })
      .catch(() => active && setCheckState('invalid'))
    return () => {
      active = false
    }
  }, [token])

  // Already signed in (e.g. verified on another device): finish onboarding there.
  const continueToOnboarding = status === 'needs-onboarding' && checkState === 'valid'
  useEffect(() => {
    if (continueToOnboarding) inviteStorage.save(token)
  }, [continueToOnboarding, token])

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'ready' && role) return <Navigate to={DASHBOARD_PATH[role]} replace />
  if (continueToOnboarding) return <Navigate to="/onboarding" replace />

  const onSubmit = handleSubmit(async (values) => {
    if (!invitation) return
    setError(null)
    try {
      inviteStorage.save(token)
      await signUp({
        email: invitation.invited_email,
        password: values.password,
        fullName: values.fullName,
        phone: blankToNull(normalizePhone(values.phone)),
        preferredLanguage: values.preferredLanguage,
        requestedAccountType: 'society_admin',
      })
      navigate('/verify-email', { state: { email: invitation.invited_email } })
    } catch (err) {
      setError(t(`authErrors.${err instanceof AuthServiceError ? err.code : 'unknown'}`))
    }
  })

  return (
    <AuthLayout title={t('society.registerTitle')} subtitle={t('society.registerSubtitle')}>
      {checkState === 'checking' && <Spinner label={t('society.checkingInvite')} />}
      {checkState === 'invalid' && (
        <Alert tone="error" title={t('society.inviteInvalidTitle')}>
          {t('society.inviteInvalid')}
        </Alert>
      )}
      {checkState === 'valid' && invitation && (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Alert tone="info" title={invitation.society_name}>
            <span className="inline-flex items-center gap-1">
              <Building2 className="size-4" aria-hidden /> {t('society.invitedAs')}
            </span>
          </Alert>
          <TextField label={t('fields.email')} value={invitation.invited_email} readOnly disabled hint={t('society.emailFixed')} />
          <TextField label={t('fields.fullName')} autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
          <TextField label={t('fields.phone')} type="tel" inputMode="tel" optional error={errors.phone?.message} {...register('phone')} />
          <SelectField label={t('fields.language')} options={languageOptions} {...register('preferredLanguage')} />
          <TextField label={t('fields.password')} type="password" autoComplete="new-password" hint={t('fields.passwordHint')} error={errors.password?.message} {...register('password')} />
          <TextField label={t('fields.confirmPassword')} type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register('confirmPassword')} />
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            {t('auth.createAccount')}
          </Button>
          <p className="text-center text-sm text-muted">
            {t('society.haveAccount')}{' '}
            <Link to="/login" onClick={() => inviteStorage.save(token)} className="font-semibold text-brand-700 hover:underline">
              {t('auth.login')}
            </Link>
          </p>
        </form>
      )}
    </AuthLayout>
  )
}
