import { zodResolver } from '@hookform/resolvers/zod'
import { BriefcaseBusiness, Building2, Home } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { SelectField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { isSupportedLanguage, languageOptions } from '@/i18n/languages'
import { AuthLayout } from '@/layouts/AuthLayout'
import { api } from '@/services/api'
import { ApiError } from '@/services/apiClient'
import type { InvitationCheck, PublicRole } from '@/types/api'
import { cn } from '@/utils/cn'
import { inviteStorage } from '@/utils/inviteStorage'
import { accountDetailsSchema, blankToNull, normalizePhone, type AccountDetailsValues } from '@/utils/validation'

const asString = (value: unknown) => (typeof value === 'string' ? value : '')

/**
 * Final registration step, after the email is verified: create the profile.
 * The account type chosen at sign-up is pre-selected, but the server decides
 * what is allowed (worker/employer publicly, society admin only by invitation).
 */
export function OnboardingPage() {
  const { t, language } = useI18n()
  const { signupHints, setProfile, refreshProfile, signOut } = useAuth()
  const hintedType = asString(signupHints.requested_account_type)
  const [accountType, setAccountType] = useState<PublicRole | null>(
    hintedType === 'worker' || hintedType === 'employer' ? hintedType : null,
  )
  const [inviteToken] = useState(() => inviteStorage.read())
  const [invitation, setInvitation] = useState<InvitationCheck | null>(null)
  const [inviteState, setInviteState] = useState<'none' | 'checking' | 'valid' | 'invalid'>(inviteToken ? 'checking' : 'none')
  const [error, setError] = useState<string | null>(null)

  const hintedLanguage = asString(signupHints.preferred_language)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AccountDetailsValues>({
    resolver: zodResolver(accountDetailsSchema),
    defaultValues: {
      fullName: asString(signupHints.full_name),
      phone: asString(signupHints.phone),
      preferredLanguage: isSupportedLanguage(hintedLanguage) ? hintedLanguage : language,
    },
  })

  useEffect(() => {
    if (!inviteToken) return
    api
      .checkInvitation(inviteToken)
      .then((result) => {
        setInvitation(result)
        setInviteState('valid')
      })
      .catch(() => {
        inviteStorage.clear()
        setInviteState('invalid')
      })
  }, [inviteToken])

  const isSocietyAdmin = inviteState === 'valid' && invitation !== null

  const onSubmit = handleSubmit(async (values) => {
    setError(null)
    const details = {
      full_name: values.fullName,
      phone: blankToNull(normalizePhone(values.phone)),
      preferred_language: values.preferredLanguage,
    }
    try {
      let profile
      if (isSocietyAdmin && inviteToken) {
        profile = await api.onboardSocietyAdmin({ ...details, invitation_token: inviteToken })
        inviteStorage.clear()
      } else if (accountType) {
        profile = await api.onboard({ ...details, account_type: accountType })
      } else {
        setError(t('onboarding.chooseType'))
        return
      }
      setProfile(profile) // the OnboardingRoute guard now redirects to the dashboard
    } catch (err) {
      if (err instanceof ApiError && err.code === 'profile_exists') {
        await refreshProfile()
        return
      }
      setError(err instanceof ApiError ? err.message : t('errors.generic'))
    }
  })

  if (inviteState === 'checking') {
    return (
      <AuthLayout title={t('onboarding.title')}>
        <Spinner label={t('society.checkingInvite')} />
      </AuthLayout>
    )
  }

  const typeButton = (type: PublicRole, label: string, Icon: typeof Home) => (
    <button
      type="button"
      onClick={() => setAccountType(type)}
      aria-pressed={accountType === type}
      className={cn(
        'flex min-h-16 flex-1 items-center justify-center gap-2 rounded-xl border-2 px-3 font-semibold',
        accountType === type ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-sand-200 bg-white',
      )}
    >
      <Icon className="size-5" aria-hidden />
      {label}
    </button>
  )

  return (
    <AuthLayout title={t('onboarding.title')} subtitle={t('onboarding.subtitle')}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {inviteState === 'invalid' && <Alert tone="warning">{t('society.inviteInvalid')}</Alert>}
        {isSocietyAdmin ? (
          <Alert tone="info" title={invitation.society_name}>
            <span className="inline-flex items-center gap-1">
              <Building2 className="size-4" aria-hidden /> {t('society.invitedAs')}
            </span>
          </Alert>
        ) : (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">{t('onboarding.iAm')}</legend>
            <div className="flex gap-3">
              {typeButton('worker', t('register.asWorker'), BriefcaseBusiness)}
              {typeButton('employer', t('register.asEmployer'), Home)}
            </div>
          </fieldset>
        )}
        <TextField label={t('fields.fullName')} autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
        <TextField label={t('fields.phone')} type="tel" inputMode="tel" optional error={errors.phone?.message} {...register('phone')} />
        <SelectField label={t('fields.language')} options={languageOptions} {...register('preferredLanguage')} />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {t('onboarding.finish')}
        </Button>
        <button type="button" onClick={() => void signOut()} className="w-full text-center text-sm font-semibold text-muted hover:text-ink">
          {t('nav.logout')}
        </button>
      </form>
    </AuthLayout>
  )
}
