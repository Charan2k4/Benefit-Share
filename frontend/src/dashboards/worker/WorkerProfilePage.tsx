import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { AccountLinks } from '@/account/AccountLinks'
import { LoginDetailsCard } from '@/account/LoginDetailsCard'
import { PrivacyCard } from '@/account/PrivacyCard'
import { AccountDetailsForm } from '@/components/forms/AccountDetailsForm'
import { LogoutButton } from '@/components/LogoutButton'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, SectionHeader } from '@/components/ui/Section'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { RowLink } from '@/components/ui/RowLink'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { MessagesCard } from '@/notifications/MessagesCard'
import { InstallApp } from '@/phone/InstallApp'
import { api } from '@/services/api'
import type { WorkerDetails } from '@/types/api'
import { blankToNull, workerDetailsSchema, type WorkerDetailsValues } from '@/utils/validation'

function WorkerDetailsForm({ worker }: { worker: WorkerDetails }) {
  const { t } = useI18n()
  const [saved, setSaved] = useState(false)
  const { error, run } = useSubmit()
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
    const updated = await run(() =>
      api.updateWorkerProfile({
        general_location: blankToNull(values.generalLocation),
        profile_information: blankToNull(values.profileInformation),
      }),
    )
    if (!updated) return
    reset({ generalLocation: updated.general_location ?? '', profileInformation: updated.profile_information ?? '' })
    setSaved(true)
  })

  const tone: StatusTone = worker.verification_status === 'verified' ? 'success' : 'neutral'

  return (
    <Block>
      <SectionHeader title={t('worker.workDetails')} />
      <StatusText tone={tone} className="mb-4">
        {t(`verification.${worker.verification_status}`)}
      </StatusText>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.generalLocation')} hint={t('fields.generalLocationHint')} optional error={errors.generalLocation?.message} {...register('generalLocation')} />
        <TextAreaField label={t('fields.aboutWork')} hint={t('fields.aboutWorkHint')} optional rows={4} error={errors.profileInformation?.message} {...register('profileInformation')} />
        {error && <Alert tone="error">{error}</Alert>}
        {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('common.save')}
        </Button>
      </form>
    </Block>
  )
}

export function WorkerProfilePage() {
  const { t } = useI18n()
  const { profile } = useAuth()
  const { data, error, loading, reload } = useAsync(api.workerProfile)
  if (loading) return <Spinner />
  if (error || !data || !profile) return <LoadError error={error!} onRetry={reload} />
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('profile.myProfile')} subtitle={t('profile.hint')} />
      <LoginDetailsCard profile={profile} />
      <MessagesCard key={String(profile.phone_verified)} />
      <WorkerDetailsForm worker={data.worker} />
      <AccountDetailsForm profile={profile} />
      <PrivacyCard worker={data.worker} />
      <RowList>
        <li>
          <RowLink to="/worker/organisations" title={t('organisations.title')}>
            {t('organisations.subtitle')}
          </RowLink>
        </li>
        <li>
          <RowLink to="/worker/work-history" title={t('jobs.title')}>
            {t('jobs.link')}
          </RowLink>
        </li>
      </RowList>
      <AccountLinks />
      <InstallApp />
      <LogoutButton />
    </div>
  )
}
