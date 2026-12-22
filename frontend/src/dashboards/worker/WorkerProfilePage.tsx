import { zodResolver } from '@hookform/resolvers/zod'
import { MapPin } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { AccountDetailsForm } from '@/components/forms/AccountDetailsForm'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import { ApiError } from '@/services/apiClient'
import type { WorkerDetails } from '@/types/api'
import { blankToNull, workerDetailsSchema, type WorkerDetailsValues } from '@/utils/validation'

function WorkerDetailsForm({ worker }: { worker: WorkerDetails }) {
  const { t } = useI18n()
  const [saved, setSaved] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<WorkerDetailsValues>({
    resolver: zodResolver(workerDetailsSchema),
    defaultValues: { generalLocation: worker.general_location ?? '', profileInformation: worker.profile_information ?? '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setSaved(false)
    setServerError(null)
    try {
      const updated = await api.updateWorkerProfile({
        general_location: blankToNull(values.generalLocation),
        profile_information: blankToNull(values.profileInformation),
      })
      reset({ generalLocation: updated.general_location ?? '', profileInformation: updated.profile_information ?? '' })
      setSaved(true)
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : t('errors.generic'))
    }
  })

  const tone = worker.verification_status === 'verified' ? 'success' : worker.verification_status === 'pending' ? 'warning' : 'neutral'

  return (
    <Card>
      <SectionHeader
        title={t('worker.workDetails')}
        description={t('worker.workDetailsHint')}
        icon={<MapPin className="size-5" aria-hidden />}
        action={<Badge tone={tone}>{t(`verification.${worker.verification_status}`)}</Badge>}
      />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.generalLocation')} hint={t('fields.generalLocationHint')} optional error={errors.generalLocation?.message} {...register('generalLocation')} />
        <TextAreaField label={t('fields.aboutWork')} hint={t('fields.aboutWorkHint')} optional rows={4} error={errors.profileInformation?.message} {...register('profileInformation')} />
        {serverError && <Alert tone="error">{serverError}</Alert>}
        {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('common.save')}
        </Button>
      </form>
    </Card>
  )
}

export function WorkerProfilePage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(api.workerProfile)
  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('profile.myProfile')} subtitle={t('profile.subtitle')} />
      <WorkerDetailsForm worker={data.worker} />
      <AccountDetailsForm profile={data.profile} />
    </div>
  )
}
