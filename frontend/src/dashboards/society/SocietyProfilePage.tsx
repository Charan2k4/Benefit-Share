import { zodResolver } from '@hookform/resolvers/zod'
import { Building2, Copy, MailPlus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { AccountDetailsForm } from '@/components/forms/AccountDetailsForm'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import { ApiError } from '@/services/apiClient'
import type { CreatedInvitation, PendingInvitation, Society } from '@/types/api'
import { inviteSchema, societyDetailsSchema, type SocietyDetailsValues } from '@/utils/validation'

function SocietyDetailsForm({ society }: { society: Society }) {
  const { t } = useI18n()
  const [saved, setSaved] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const toValues = (s: Society): SocietyDetailsValues => ({ societyName: s.society_name, address: s.address, city: s.city, state: s.state })
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<SocietyDetailsValues>({ resolver: zodResolver(societyDetailsSchema), defaultValues: toValues(society) })

  const onSubmit = handleSubmit(async (values) => {
    setSaved(false)
    setServerError(null)
    try {
      const updated = await api.updateSocietyProfile({
        society_name: values.societyName,
        address: values.address,
        city: values.city,
        state: values.state,
      })
      reset(toValues(updated))
      setSaved(true)
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : t('errors.generic'))
    }
  })

  return (
    <Card>
      <SectionHeader title={t('societyProfile.details')} icon={<Building2 className="size-5" aria-hidden />} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.societyName')} error={errors.societyName?.message} {...register('societyName')} />
        <TextField label={t('fields.address')} error={errors.address?.message} {...register('address')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t('fields.city')} error={errors.city?.message} {...register('city')} />
          <TextField label={t('fields.state')} error={errors.state?.message} {...register('state')} />
        </div>
        {serverError && <Alert tone="error">{serverError}</Alert>}
        {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('common.save')}
        </Button>
      </form>
    </Card>
  )
}

function InviteAdminCard({ pending }: { pending: PendingInvitation[] }) {
  const { t } = useI18n()
  const [invitations, setInvitations] = useState(pending)
  const [created, setCreated] = useState<CreatedInvitation | null>(null)
  const [copied, setCopied] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string }>({ resolver: zodResolver(inviteSchema) })

  const onSubmit = handleSubmit(async ({ email }) => {
    setServerError(null)
    setCopied(false)
    try {
      const result = await api.inviteSocietyAdmin(email)
      setCreated(result)
      setInvitations(await api.societyInvitations())
      reset({ email: '' })
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : t('errors.generic'))
    }
  })

  const copy = async () => {
    if (!created) return
    await navigator.clipboard.writeText(created.invitation_url)
    setCopied(true)
  }

  return (
    <Card>
      <SectionHeader title={t('societyProfile.inviteTitle')} description={t('societyProfile.inviteHint')} icon={<MailPlus className="size-5" aria-hidden />} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.email')} type="email" error={errors.email?.message} {...register('email')} />
        {serverError && <Alert tone="error">{serverError}</Alert>}
        <Button type="submit" loading={isSubmitting}>
          {t('societyProfile.createInvite')}
        </Button>
      </form>
      {created && (
        <Alert tone="success" title={t('societyProfile.inviteCreated', { email: created.invited_email })} className="mt-4">
          <p>{t('societyProfile.inviteShareOnce')}</p>
          <p className="mt-2 break-all rounded-lg bg-white/70 p-2 font-mono text-xs">{created.invitation_url}</p>
          <Button variant="secondary" className="mt-2" onClick={() => void copy()} icon={<Copy className="size-4" aria-hidden />}>
            {copied ? t('common.copied') : t('common.copy')}
          </Button>
        </Alert>
      )}
      {invitations.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">{t('societyProfile.pending')}</h3>
          <ul className="divide-y divide-sand-200 text-sm">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex justify-between gap-3 py-2">
                <span>{invitation.invited_email}</span>
                <span className="text-muted">{t('societyProfile.expires', { date: new Date(invitation.expires_at).toLocaleDateString() })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}

const loadSocietyProfile = () => Promise.all([api.societyProfile(), api.societyInvitations()])

export function SocietyProfilePage() {
  const { t } = useI18n()
  const { profile } = useAuth()
  const { data, error, loading, reload } = useAsync(loadSocietyProfile)
  if (loading) return <Spinner />
  if (error || !data || !profile) return <LoadError error={error!} onRetry={reload} />
  const [society, invitations] = data
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('societyProfile.title')} />
      <SocietyDetailsForm society={society} />
      <InviteAdminCard pending={invitations} />
      <AccountDetailsForm profile={profile} />
    </div>
  )
}
