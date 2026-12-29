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
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { History } from '@/organisations/History'
import { MessagesCard } from '@/notifications/MessagesCard'
import { InstallApp } from '@/phone/InstallApp'
import { api } from '@/services/api'
import type { AgencyDetails } from '@/types/api'
import { agencyDetailsSchema, blankToNull, normalizePhone, splitList, type AgencyDetailsValues } from '@/utils/validation'

const toValues = (agency: AgencyDetails): AgencyDetailsValues => ({
  companyName: agency.company_name,
  contactPerson: agency.contact_person,
  contactPhone: agency.contact_phone,
  city: agency.city,
  serviceAreas: agency.service_areas.join(', '),
  gstNumber: agency.gst_number ?? '',
})

function AgencyDetailsForm({ agency }: { agency: AgencyDetails }) {
  const { t } = useI18n()
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useSubmit()
  const { register, handleSubmit, reset, formState } = useForm<AgencyDetailsValues>({
    resolver: zodResolver(agencyDetailsSchema),
    defaultValues: toValues(agency),
  })
  const errors = formState.errors
  const onSubmit = handleSubmit(async (values) => {
    setSaved(false)
    const updated = await run(() =>
      api.updateAgencyProfile({
        company_name: values.companyName,
        contact_person: values.contactPerson,
        contact_phone: normalizePhone(values.contactPhone),
        city: values.city,
        service_areas: splitList(values.serviceAreas),
        gst_number: blankToNull(values.gstNumber),
      }),
    )
    if (!updated) return
    reset(toValues(updated))
    setSaved(true)
  })
  return (
    <Block>
      <SectionHeader title={t('agency.details')} description={t('agency.detailsHint')} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.companyName')} error={errors.companyName?.message} {...register('companyName')} />
        <TextField label={t('fields.contactPerson')} error={errors.contactPerson?.message} {...register('contactPerson')} />
        <TextField label={t('fields.contactPhone')} type="tel" inputMode="tel" error={errors.contactPhone?.message} {...register('contactPhone')} />
        <TextField label={t('fields.city')} error={errors.city?.message} {...register('city')} />
        <TextField label={t('fields.serviceAreas')} hint={t('fields.serviceAreasHint')} optional error={errors.serviceAreas?.message} {...register('serviceAreas')} />
        <TextField label={t('fields.gst')} optional autoCapitalize="characters" error={errors.gstNumber?.message} {...register('gstNumber')} />
        {error && <Alert tone="error">{error}</Alert>}
        {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={busy} disabled={!formState.isDirty}>
          {t('common.save')}
        </Button>
      </form>
    </Block>
  )
}

export function AgencyProfilePage() {
  const { t } = useI18n()
  const { profile } = useAuth()
  const { data: agency, error, loading, reload } = useAsync(api.agencyProfile)
  if (loading) return <Spinner />
  if (error || !agency || !profile) return <LoadError error={error!} onRetry={reload} />
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('nav.agency')} subtitle={t('agency.profileHint')} />
      <AgencyDetailsForm agency={agency} />
      <History load={api.agencyHistory} />
      <AccountDetailsForm profile={profile} />
      <LoginDetailsCard profile={profile} />
      <MessagesCard key={String(profile.phone_verified)} />
      <AccountLinks />
      <InstallApp />
      <LogoutButton />
    </div>
  )
}
