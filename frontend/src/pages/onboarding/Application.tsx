/** Staffing agencies ask to join. The BenefitShare team approves them. */
import { zodResolver } from '@hookform/resolvers/zod'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { FormButtons } from '@/pages/onboarding/FormButtons'
import { asString } from '@/utils/format'
import { api, type ApplicationInput } from '@/services/api'
import type { OrganisationApplication } from '@/types/api'
import { formatDate } from '@/utils/money'
import {
  agencyApplicationSchema,
  blankToNull,
  normalizePhone,
  splitList,
  type AgencyApplicationValues,
} from '@/utils/validation'

interface FormProps {
  rejected: OrganisationApplication | null
  onBack?: () => void
}

export function RejectedNote({ application }: { application: OrganisationApplication | null }) {
  const { t } = useI18n()
  if (application?.status !== 'rejected') return null
  return (
    <Alert tone="warning" title={t('apply.rejected', { name: application.organisation_name })}>
      {application.decision_note && <p>{application.decision_note}</p>}
      <p>{t('apply.tryAgain')}</p>
    </Alert>
  )
}

/** Sends the application; the page then shows the waiting screen. */
function useApply() {
  const { refreshProfile } = useAuth()
  const { busy, error, run } = useSubmit()
  const apply = (body: ApplicationInput) =>
    run(async () => {
      await api.applyToJoin(body)
      await refreshProfile()
    })
  return { busy, error, apply }
}

export function AgencyApplicationForm({ rejected, onBack }: FormProps) {
  const { t, language } = useI18n()
  const { confirmed, signupHints } = useAuth()
  const { busy, error, apply } = useApply()
  const { register, handleSubmit, formState } = useForm<AgencyApplicationValues>({
    resolver: zodResolver(agencyApplicationSchema),
    defaultValues: { companyName: '', contactPerson: asString(signupHints.full_name), contactPhone: confirmed.phone ?? '', city: '', serviceAreas: '', gstNumber: '', message: '' },
  })
  const errors = formState.errors
  const onSubmit = handleSubmit((values) =>
    apply({
      kind: 'staffing_agency',
      applicant_name: values.contactPerson,
      contact_phone: normalizePhone(values.contactPhone),
      preferred_language: language,
      organisation_name: values.companyName,
      address: null,
      city: values.city,
      state: null,
      service_areas: splitList(values.serviceAreas),
      gst_number: blankToNull(values.gstNumber),
      message: blankToNull(values.message),
    }),
  )
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <RejectedNote application={rejected} />
      <TextField label={t('fields.companyName')} autoComplete="organization" error={errors.companyName?.message} {...register('companyName')} />
      <TextField label={t('fields.contactPerson')} autoComplete="name" error={errors.contactPerson?.message} {...register('contactPerson')} />
      <TextField label={t('fields.contactPhone')} hint={t('apply.phoneHint')} type="tel" inputMode="tel" autoComplete="tel" error={errors.contactPhone?.message} {...register('contactPhone')} />
      <TextField label={t('fields.city')} error={errors.city?.message} {...register('city')} />
      <TextField label={t('fields.serviceAreas')} hint={t('fields.serviceAreasHint')} optional error={errors.serviceAreas?.message} {...register('serviceAreas')} />
      <TextField label={t('fields.gst')} optional autoCapitalize="characters" error={errors.gstNumber?.message} {...register('gstNumber')} />
      <TextAreaField label={t('apply.agencyMessage')} optional rows={2} error={errors.message?.message} {...register('message')} />
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons label={t('apply.send')} busy={busy} onBack={onBack} />
    </form>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-semibold">{children}</dd>
    </div>
  )
}

/** Sent and not answered yet: what was sent, when, and what happens next. No promise about how long it takes. */
export function ApplicationWaiting({ application }: { application: OrganisationApplication }) {
  const { t, language } = useI18n()
  const { refreshProfile } = useAuth()
  const { busy, error, run } = useSubmit()
  const withdraw = () =>
    run(async () => {
      await api.withdrawApplication()
      await refreshProfile()
    })
  return (
    <div className="space-y-5">
      <dl className="divide-y divide-sand-300 border-y border-sand-300">
        <Fact label={t('waiting.organisation')}>{application.organisation_name}</Fact>
        <Fact label={t('waiting.sent')}>{formatDate(application.created_at, language)}</Fact>
        <Fact label={t('waiting.status')}>{t('waiting.pending')}</Fact>
      </dl>
      <p className="text-lg">{t('waiting.applicationNext')}</p>
      <p className="text-muted">{t('waiting.applicationThen')}</p>
      {error && <Alert tone="error">{error}</Alert>}
      <Button size="lg" className="w-full" onClick={() => void run(refreshProfile)} loading={busy}>
        {t('waiting.checkAgain')}
      </Button>
      <Button variant="secondary" className="w-full" onClick={() => void withdraw()} disabled={busy}>
        {t('waiting.withdraw')}
      </Button>
    </div>
  )
}
