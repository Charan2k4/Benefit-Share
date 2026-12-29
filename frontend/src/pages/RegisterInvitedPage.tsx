import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuthAction } from '@/account/useAuthAction'
import { RoleNotice } from '@/components/RoleNotice'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { FullPageSpinner, Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { AuthLayout } from '@/layouts/AuthLayout'
import { api } from '@/services/api'
import { ApiError } from '@/services/apiClient'
import { signUp } from '@/services/authService'
import type { InvitationCheck } from '@/types/api'
import { inviteStorage, type InvitationKind } from '@/utils/inviteStorage'
import { dashboardPath } from '@/utils/roles'
import { newPasswordSchema, type NewPasswordValues } from '@/utils/validation'

/** Why a link does not work: used, too old, taken back or wrong. Only somebody who has the link sees it. */
export function BadInvitation({ problem }: { problem: ApiError | null }) {
  const { t, tError } = useI18n()
  return (
    <Alert tone="error" title={t('society.inviteInvalidTitle')}>
      {problem ? tError(problem) : t('society.inviteInvalid')}
    </Alert>
  )
}

/** Step 1: choose a password. The email in the invitation cannot be changed. */
function PasswordForm({ invitation, kind }: { invitation: InvitationCheck; kind: InvitationKind }) {
  const { t, language } = useI18n()
  const navigate = useNavigate()
  const { busy, error, run } = useAuthAction()
  const { register, handleSubmit, formState } = useForm<NewPasswordValues>({ resolver: zodResolver(newPasswordSchema) })
  const email = invitation.invited_email
  const onSubmit = handleSubmit(async ({ password }) => {
    const sent = await run(() =>
      signUp({
        email,
        password,
        fullName: invitation.invited_name ?? '',
        preferredLanguage: language,
        requestedAccountType: kind === 'office_helper' ? 'society_helper' : 'society_admin',
      }),
    )
    if (sent) navigate('/verify-email', { state: { email, who: 'organisation' } })
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <TextField label={t('fields.email')} value={email} readOnly disabled hint={t('society.emailFixed')} />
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
        {t('auth.join')}
      </Button>
      <p className="flex flex-wrap items-center gap-x-2 text-muted">
        {t('society.haveAccount')} <TextLink to="/login?for=organisation">{t('auth.login')}</TextLink>
      </p>
    </form>
  )
}

/** An office helper whose work ended may join again with the same account. */
function JoinAgain({ token }: { token: string }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { busy, error, run } = useSubmit()
  const join = async () => {
    if (!(await run(() => api.joinOffice(token)))) return
    inviteStorage.clear()
    navigate(dashboardPath('society_helper'), { replace: true })
  }
  return (
    <div className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <Button size="lg" className="w-full" loading={busy} onClick={() => void join()}>
        {t('auth.join')}
      </Button>
    </div>
  )
}

/**
 * /register/society?token=…  the link for an administrator of a society, and
 * /register/office?token=…   the link for an office helper.
 */
export function RegisterInvitedPage({ kind }: { kind: InvitationKind }) {
  const { t } = useI18n()
  const { status, role } = useAuth()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [invitation, setInvitation] = useState<InvitationCheck | null>(null)
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [invalid, setInvalid] = useState(!token)

  useEffect(() => {
    if (!token) return
    let active = true
    api
      .checkInvitation(token, kind)
      .then((result) => {
        if (!active) return
        // Kept until the email is confirmed: that link opens a new tab.
        inviteStorage.save(token, kind)
        setInvitation(result)
      })
      .catch((error: unknown) => {
        if (!active) return
        setProblem(error instanceof ApiError ? error : null)
        setInvalid(true)
      })
    return () => {
      active = false
    }
  }, [token, kind])

  if (status === 'loading') return <FullPageSpinner />
  if (status === 'needs-onboarding' && invitation) return <Navigate to="/onboarding" replace />
  // One login has one role: nobody is turned into an administrator or a helper.
  const canJoinAgain = role === 'society_helper' && kind === 'office_helper'
  if (status === 'ready' && role && invitation && !canJoinAgain) return <RoleNotice role={role} invitedEmail={invitation.invited_email} />

  const helper = kind === 'office_helper'
  return (
    <AuthLayout title={t(helper ? 'office.registerTitle' : 'society.registerTitle')} subtitle={invitation ? t('society.registerSubtitle') : undefined}>
      {!invitation && !invalid && <Spinner label={t('society.checkingInvite')} />}
      {invalid && <BadInvitation problem={problem} />}
      {invitation && (
        <div className="space-y-5">
          <Alert title={invitation.society_name}>{t(helper ? 'office.invitedAs' : 'society.invitedAs')}</Alert>
          {canJoinAgain ? <JoinAgain token={token} /> : <PasswordForm invitation={invitation} kind={kind} />}
        </div>
      )}
    </AuthLayout>
  )
}
