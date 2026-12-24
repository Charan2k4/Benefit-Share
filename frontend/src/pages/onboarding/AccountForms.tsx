/** The last step for people who can join on their own (or by invitation). */
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { Alert } from '@/components/ui/Alert'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { FormButtons } from '@/pages/onboarding/FormButtons'
import { useCreateProfile } from '@/pages/onboarding/useCreateProfile'
import { asString } from '@/utils/format'
import { api } from '@/services/api'
import type { InvitationCheck, RecoveryRequest } from '@/types/api'
import { inviteStorage } from '@/utils/inviteStorage'
import { formatPhone } from '@/utils/phone'
import {
  accountDetailsSchema,
  blankToNull,
  normalizePhone,
  workerOnboardingSchema,
  type AccountDetailsValues,
  type WorkerOnboardingValues,
} from '@/utils/validation'

interface WorkerFormProps {
  rejectedRecovery: RecoveryRequest | null
  onOldAccount: () => void
  onBack?: () => void
}

export function WorkerForm({ rejectedRecovery, onOldAccount, onBack }: WorkerFormProps) {
  const { t, language } = useI18n()
  const { confirmed, signupHints } = useAuth()
  const { busy, error, create } = useCreateProfile()
  const { register, handleSubmit, formState } = useForm<WorkerOnboardingValues>({
    resolver: zodResolver(workerOnboardingSchema),
    defaultValues: { fullName: asString(signupHints.full_name), generalLocation: '', profileInformation: '' },
  })
  const errors = formState.errors
  const onSubmit = handleSubmit((values) =>
    create(() =>
      api.onboard({
        account_type: 'worker',
        full_name: values.fullName,
        preferred_language: language,
        general_location: blankToNull(values.generalLocation),
        profile_information: blankToNull(values.profileInformation),
      }),
    ),
  )

  return (
    <div className="space-y-6">
      {rejectedRecovery?.status === 'rejected' && (
        <Alert tone="warning" title={t('recovery.rejected')}>
          {rejectedRecovery.decision_note}
        </Alert>
      )}
      <Alert tone="success">{t('onboarding.phoneConfirmed', { phone: formatPhone(confirmed.phone) })}</Alert>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <TextField label={t('onboarding.yourName')} autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
        <TextField
          label={t('fields.generalLocation')}
          hint={t('fields.generalLocationHint')}
          optional
          error={errors.generalLocation?.message}
          {...register('generalLocation')}
        />
        <TextAreaField
          label={t('fields.aboutWork')}
          hint={t('fields.aboutWorkHint')}
          optional
          rows={2}
          error={errors.profileInformation?.message}
          {...register('profileInformation')}
        />
        {error && <Alert tone="error">{error}</Alert>}
        <FormButtons label={t('onboarding.finish')} busy={busy} onBack={onBack} />
      </form>
      <div className="border-t border-sand-200 pt-4">
        <button type="button" onClick={onOldAccount} className="min-h-12 text-left font-semibold text-brand-700 underline underline-offset-4">
          {t('recovery.link')}
        </button>
      </div>
    </div>
  )
}

/** Name and contact number: all that an employer or an invited administrator needs. */
function NameAndPhoneForm({ busy, error, onBack, onSave }: { busy: boolean; error: string | null; onBack?: () => void; onSave: (values: AccountDetailsValues) => void }) {
  const { t, language } = useI18n()
  const { signupHints } = useAuth()
  const { register, handleSubmit, formState } = useForm<AccountDetailsValues>({
    resolver: zodResolver(accountDetailsSchema),
    defaultValues: { fullName: asString(signupHints.full_name), phone: '', preferredLanguage: language },
  })
  return (
    <form onSubmit={handleSubmit(onSave)} noValidate className="space-y-5">
      <TextField label={t('onboarding.yourName')} autoComplete="name" error={formState.errors.fullName?.message} {...register('fullName')} />
      <TextField
        label={t('fields.contactPhone')}
        hint={t('onboarding.contactPhoneHint')}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        optional
        error={formState.errors.phone?.message}
        {...register('phone')}
      />
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons label={t('onboarding.finish')} busy={busy} onBack={onBack} />
    </form>
  )
}

export function EmployerForm({ onBack }: { onBack?: () => void }) {
  const { language } = useI18n()
  const { busy, error, create } = useCreateProfile()
  const save = (values: AccountDetailsValues) =>
    void create(() =>
      api.onboard({
        account_type: 'employer',
        full_name: values.fullName,
        preferred_language: language,
        phone: blankToNull(normalizePhone(values.phone)),
      }),
    )
  return <NameAndPhoneForm busy={busy} error={error} onBack={onBack} onSave={save} />
}

export function InvitedAdminForm({ invitation, token }: { invitation: InvitationCheck; token: string }) {
  const { t, language } = useI18n()
  const { busy, error, create } = useCreateProfile()
  const save = (values: AccountDetailsValues) =>
    void create(async () => {
      const profile = await api.onboardSocietyAdmin({
        full_name: values.fullName,
        phone: blankToNull(normalizePhone(values.phone)),
        preferred_language: language,
        invitation_token: token,
      })
      inviteStorage.clear()
      return profile
    })
  return (
    <div className="space-y-5">
      <Alert title={invitation.society_name}>{t('society.invitedAs')}</Alert>
      <NameAndPhoneForm busy={busy} error={error} onSave={save} />
    </div>
  )
}
