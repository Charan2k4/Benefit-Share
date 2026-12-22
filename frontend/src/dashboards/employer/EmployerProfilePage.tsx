import { zodResolver } from '@hookform/resolvers/zod'
import { Home } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { AccountDetailsForm } from '@/components/forms/AccountDetailsForm'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { SelectField, TextAreaField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { ConnectionCodeCard } from '@/dashboards/employer/ConnectionCodeCard'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import { ApiError } from '@/services/apiClient'
import type { EmployerDetails, SocietySummary } from '@/types/api'
import { blankToNull, householdSchema, type HouseholdValues } from '@/utils/validation'

function HouseholdForm({ employer, societies }: { employer: EmployerDetails; societies: SocietySummary[] }) {
  const { t } = useI18n()
  const [saved, setSaved] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const toValues = (e: EmployerDetails): HouseholdValues => ({
    householdName: e.household_name ?? '',
    householdSize: e.household_size ? String(e.household_size) : '',
    householdAddress: e.household_address ?? '',
    societyId: e.society?.id ?? '',
    additionalInformation: e.additional_information ?? '',
  })
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<HouseholdValues>({ resolver: zodResolver(householdSchema), defaultValues: toValues(employer) })

  const onSubmit = handleSubmit(async (values) => {
    setSaved(false)
    setServerError(null)
    try {
      const updated = await api.updateEmployerProfile({
        household_name: blankToNull(values.householdName),
        household_size: values.householdSize.trim() === '' ? null : Number(values.householdSize),
        household_address: blankToNull(values.householdAddress),
        additional_information: blankToNull(values.additionalInformation),
        society_id: values.societyId || null,
      })
      reset(toValues(updated))
      setSaved(true)
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : t('errors.generic'))
    }
  })

  const societyOptions = [
    { value: '', label: t('employer.notInSociety') },
    ...societies.map((s) => ({ value: s.id, label: `${s.society_name}, ${s.city}` })),
  ]

  return (
    <Card>
      <SectionHeader title={t('employer.household')} description={t('employer.householdHint')} icon={<Home className="size-5" aria-hidden />} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.householdName')} hint={t('fields.householdNameHint')} optional error={errors.householdName?.message} {...register('householdName')} />
        <TextField label={t('fields.householdSize')} optional inputMode="numeric" error={errors.householdSize?.message} {...register('householdSize')} />
        <TextAreaField label={t('fields.householdAddress')} optional rows={2} error={errors.householdAddress?.message} {...register('householdAddress')} />
        <SelectField label={t('fields.society')} hint={t('fields.societyHint')} options={societyOptions} {...register('societyId')} />
        <TextField label={t('fields.additionalInformation')} optional error={errors.additionalInformation?.message} {...register('additionalInformation')} />
        {serverError && <Alert tone="error">{serverError}</Alert>}
        {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('common.save')}
        </Button>
      </form>
    </Card>
  )
}

const loadEmployerProfile = () => Promise.all([api.employerProfile(), api.societyDirectory()])

export function EmployerProfilePage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(loadEmployerProfile)
  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [{ profile, employer }, societies] = data
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('profile.myProfile')} subtitle={t('profile.subtitle')} />
      <ConnectionCodeCard code={employer.connection_code} allowRegenerate />
      <HouseholdForm employer={employer} societies={societies} />
      <AccountDetailsForm profile={profile} />
    </div>
  )
}
