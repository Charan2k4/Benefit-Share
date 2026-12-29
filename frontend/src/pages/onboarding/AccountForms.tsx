/** The last step for people who can join on their own (or by invitation). */
import { zodResolver } from '@hookform/resolvers/zod'
import { useState, type FormEvent } from 'react'
import { useForm } from 'react-hook-form'
import { VolunteerDetailsForm } from '@/assistance/VolunteerDetailsForm'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { useAgreement } from '@/legal/useAgreement'
import { FormButtons } from '@/pages/onboarding/FormButtons'
import { useCreateProfile } from '@/pages/onboarding/useCreateProfile'
import { asString } from '@/utils/format'
import { api } from '@/services/api'
import type { InvitationCheck, RecoveryRequest, VolunteerDetails } from '@/types/api'
import { inviteStorage, type StoredInvitation } from '@/utils/inviteStorage'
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
  const { agreed, box } = useAgreement()
  const { register, handleSubmit, formState, trigger } = useForm<WorkerOnboardingValues>({
    resolver: zodResolver(workerOnboardingSchema),
    defaultValues: { fullName: asString(signupHints.full_name), generalLocation: '', profileInformation: '' },
  })
  const errors = formState.errors
  const save = handleSubmit((values) =>
    create(() =>
      api.onboard({
        account_type: 'worker',
        full_name: values.fullName,
        preferred_language: language,
        accept_terms: true,
        general_location: blankToNull(values.generalLocation),
        profile_information: blankToNull(values.profileInformation),
      }),
    ),
  )
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (agreed()) void save()
    else void trigger()
  }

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
        {box}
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

interface NameAndPhoneProps {
  busy: boolean
  error: string | null
  /** The name in the invitation. */
  name?: string | null
  /** Who sees the number. */
  contactHint: string
  onBack?: () => void
  onSave: (values: AccountDetailsValues) => void
}

/** Name and, when no number is confirmed yet, a contact number: all that an employer or an invited person needs. */
function NameAndPhoneForm({ busy, error, name, contactHint, onBack, onSave }: NameAndPhoneProps) {
  const { t, language } = useI18n()
  const { confirmed, signupHints } = useAuth()
  const { agreed, box } = useAgreement()
  const { register, handleSubmit, formState, trigger } = useForm<AccountDetailsValues>({
    resolver: zodResolver(accountDetailsSchema),
    defaultValues: { fullName: asString(signupHints.full_name) || (name ?? ''), phone: '', preferredLanguage: language },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (agreed()) void handleSubmit(onSave)()
    else void trigger()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {confirmed.phone && (
        <Alert tone="success" title={t('onboarding.phoneConfirmed', { phone: formatPhone(confirmed.phone) })}>
          {contactHint}
        </Alert>
      )}
      <TextField label={t('onboarding.yourName')} autoComplete="name" error={formState.errors.fullName?.message} {...register('fullName')} />
      {!confirmed.phone && (
        <TextField
          label={t('fields.contactPhone')}
          hint={contactHint}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          optional
          error={formState.errors.phone?.message}
          {...register('phone')}
        />
      )}
      {box}
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons label={t('onboarding.finish')} busy={busy} onBack={onBack} />
    </form>
  )
}

export function EmployerForm({ onBack }: { onBack?: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, create } = useCreateProfile()
  const save = (values: AccountDetailsValues) =>
    void create(() =>
      api.onboard({
        account_type: 'employer',
        full_name: values.fullName,
        preferred_language: language,
        accept_terms: true,
        phone: blankToNull(normalizePhone(values.phone)),
      }),
    )
  return <NameAndPhoneForm busy={busy} error={error} contactHint={t('onboarding.contactPhoneHint')} onBack={onBack} onSave={save} />
}

/** The last step for an invited administrator (starts at once) or office helper (the administrator still has to say yes). */
export function InvitedForm({ invitation, invite }: { invitation: InvitationCheck; invite: StoredInvitation }) {
  const { t, language } = useI18n()
  const { busy, error, create } = useCreateProfile()
  const helper = invite.kind === 'office_helper'
  const save = (values: AccountDetailsValues) =>
    void create(async () => {
      const join = helper ? api.onboardHelper : api.onboardSocietyAdmin
      const profile = await join({
        full_name: values.fullName,
        phone: blankToNull(normalizePhone(values.phone)),
        preferred_language: language,
        invitation_token: invite.token,
        accept_terms: true,
      })
      inviteStorage.clear()
      return profile
    })
  return (
    <div className="space-y-5">
      <Alert title={invitation.society_name}>{t(helper ? 'office.invitedAs' : 'society.invitedAs')}</Alert>
      <NameAndPhoneForm busy={busy} error={error} name={invitation.invited_name} contactHint={t('onboarding.officePhoneHint')} onSave={save} />
    </div>
  )
}

/** An account only for volunteering. The BenefitShare team checks it before anything else is shown. */
export function VolunteerForm({ onBack }: { onBack: () => void }) {
  const { t, language } = useI18n()
  const { signupHints } = useAuth()
  const { busy, error, create } = useCreateProfile()
  const { agreed, box } = useAgreement()
  const [name, setName] = useState(asString(signupHints.full_name))
  const [nameError, setNameError] = useState<string>()
  const save = (offer: VolunteerDetails) => {
    const hasName = name.trim().length >= 2
    setNameError(hasName ? undefined : t('validation.nameLength'))
    if (!agreed() || !hasName) return
    void create(() => api.onboardVolunteer({ full_name: name.trim(), preferred_language: language, accept_terms: true, offer }))
  }
  return (
    <div className="space-y-3">
      <VolunteerDetailsForm
        saved={null}
        button={t('volunteer.send')}
        busy={busy}
        error={error}
        onSubmit={save}
        before={<TextField label={t('onboarding.yourName')} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} error={nameError} />}
        after={box}
      />
      <Button variant="ghost" onClick={onBack} disabled={busy}>
        {t('common.back')}
      </Button>
    </div>
  )
}
