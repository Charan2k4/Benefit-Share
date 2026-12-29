import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { AccountLinks } from '@/account/AccountLinks'
import { LoginDetailsCard } from '@/account/LoginDetailsCard'
import { AccountDetailsForm } from '@/components/forms/AccountDetailsForm'
import { LogoutButton } from '@/components/LogoutButton'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, SectionHeader } from '@/components/ui/Section'
import { SelectField, TextAreaField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { HouseholdCodeCard } from '@/dashboards/employer/HouseholdCodeCard'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { MessagesCard } from '@/notifications/MessagesCard'
import { InstallApp } from '@/phone/InstallApp'
import { api } from '@/services/api'
import { MySociety } from '@/society/MySociety'
import type { EmployerDetails, SocietySummary } from '@/types/api'
import { blankToNull, householdSchema, type HouseholdValues } from '@/utils/validation'

interface HouseholdFormProps {
  employer: EmployerDetails
  societies: SocietySummary[]
  /** Building and flat, as the society knows it. */
  unit: string | null
  onSaved: () => void
}

function HouseholdForm({ employer, societies, unit, onSaved }: HouseholdFormProps) {
  const { t } = useI18n()
  const [saved, setSaved] = useState(false)
  const { error, run } = useSubmit()
  const toValues = (e: EmployerDetails, flat: string | null): HouseholdValues => ({
    householdName: e.household_name ?? '',
    householdSize: e.household_size ? String(e.household_size) : '',
    householdAddress: e.household_address ?? '',
    societyId: e.society?.id ?? '',
    societyUnit: flat ?? '',
    additionalInformation: e.additional_information ?? '',
  })
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<HouseholdValues>({ resolver: zodResolver(householdSchema), defaultValues: toValues(employer, unit) })

  const onSubmit = handleSubmit(async (values) => {
    setSaved(false)
    const updated = await run(() =>
      api.updateEmployerProfile({
        household_name: blankToNull(values.householdName),
        household_size: values.householdSize.trim() === '' ? null : Number(values.householdSize),
        household_address: blankToNull(values.householdAddress),
        additional_information: blankToNull(values.additionalInformation),
        society_id: values.societyId || null,
        ...(values.societyId && { society_unit: blankToNull(values.societyUnit) }),
      }),
    )
    if (!updated) return
    reset(toValues(updated, values.societyUnit))
    setSaved(true)
    onSaved()
  })

  const societyOptions = [
    { value: '', label: t('employer.notInSociety') },
    ...societies.map((s) => ({ value: s.id, label: `${s.society_name}, ${s.city}` })),
  ]

  return (
    <Block>
      <SectionHeader title={t('employer.household')} description={t('employer.householdHint')} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.householdName')} hint={t('fields.householdNameHint')} optional error={errors.householdName?.message} {...register('householdName')} />
        <TextField label={t('fields.householdSize')} optional inputMode="numeric" error={errors.householdSize?.message} {...register('householdSize')} />
        <TextAreaField label={t('fields.householdAddress')} optional rows={2} error={errors.householdAddress?.message} {...register('householdAddress')} />
        <SelectField label={t('fields.society')} hint={t('fields.societyHint')} options={societyOptions} {...register('societyId')} />
        {watch('societyId') !== '' && <TextField label={t('homes.unit')} optional error={errors.societyUnit?.message} {...register('societyUnit')} />}
        <TextField label={t('fields.additionalInformation')} optional error={errors.additionalInformation?.message} {...register('additionalInformation')} />
        {error && <Alert tone="error">{error}</Alert>}
        {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('common.save')}
        </Button>
      </form>
    </Block>
  )
}

const loadEmployerProfile = () => Promise.all([api.employerProfile(), api.societyDirectory(), api.mySociety()])

export function EmployerProfilePage() {
  const { t } = useI18n()
  const { profile } = useAuth()
  const { data, error, loading, reload } = useAsync(loadEmployerProfile)
  if (loading && !data) return <Spinner />
  if (error || !data || !profile) return <LoadError error={error!} onRetry={reload} />
  const [{ employer }, societies, society] = data
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('profile.myProfile')} subtitle={t('profile.hint')} />
      <HouseholdForm employer={employer} societies={societies} unit={society.unit} onSaved={reload} />
      <MySociety view={society} onChanged={reload} />
      <HouseholdCodeCard employer={employer} manage />
      <AccountDetailsForm profile={profile} />
      <LoginDetailsCard profile={profile} />
      <MessagesCard key={String(profile.phone_verified)} />
      <AccountLinks />
      <InstallApp />
      <LogoutButton />
    </div>
  )
}
