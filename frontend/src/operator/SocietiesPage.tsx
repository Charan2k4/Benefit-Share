import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { CopyButton } from '@/components/ShareButtons'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { SelectField, TextField } from '@/components/ui/Field'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { InvitationForOperator, InvitationLink, SocietyForOperator } from '@/types/api'
import { formatDate } from '@/utils/money'
import { emailOnlySchema, societyDetailsSchema, type SocietyDetailsValues } from '@/utils/validation'

const TONE: Record<InvitationForOperator['status'], StatusTone> = { active: 'warning', used: 'success', expired: 'neutral', revoked: 'neutral' }

function AddSociety({ onAdded }: { onAdded: (societies: SocietyForOperator[]) => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [done, setDone] = useState(false)
  const { register, handleSubmit, reset, formState } = useForm<SocietyDetailsValues>({
    resolver: zodResolver(societyDetailsSchema),
    defaultValues: { societyName: '', address: '', city: '', state: '' },
  })
  const { errors } = formState
  const save = handleSubmit(async (values) => {
    setDone(false)
    const societies = await run(() => api.addSociety({ society_name: values.societyName, address: values.address, city: values.city, state: values.state }))
    if (!societies) return
    reset()
    setDone(true)
    onAdded(societies)
  })
  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <TextField label={t('fields.societyName')} error={errors.societyName?.message} {...register('societyName')} />
      <TextField label={t('fields.address')} error={errors.address?.message} {...register('address')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('fields.city')} error={errors.city?.message} {...register('city')} />
        <TextField label={t('fields.state')} error={errors.state?.message} {...register('state')} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {done && <Alert tone="success">{t('operator.societyAdded')}</Alert>}
      <Button type="submit" loading={busy}>
        {t('operator.addSociety')}
      </Button>
    </form>
  )
}

function Invite({ societies, onInvited }: { societies: SocietyForOperator[]; onInvited: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [society, setSociety] = useState('')
  const [email, setEmail] = useState('')
  const [errors, setErrors] = useState<{ society?: string; email?: string }>({})
  const [link, setLink] = useState<InvitationLink | null>(null)
  const submit = async () => {
    const address = emailOnlySchema.safeParse({ email })
    setErrors({ society: society ? undefined : t('validation.required'), email: address.success ? undefined : t('validation.emailInvalid') })
    if (!society || !address.success) return
    const created = await run(() => api.inviteAdministrator({ society_id: society, email: address.data.email }))
    if (!created) return
    setLink(created)
    setEmail('')
    onInvited()
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      noValidate
      className="space-y-4"
    >
      <SelectField
        label={t('fields.societyName')}
        value={society}
        onChange={(event) => setSociety(event.target.value)}
        options={[{ value: '', label: t('operator.chooseSociety') }, ...societies.map((item) => ({ value: item.id, label: `${item.society_name}, ${item.city}` }))]}
        error={errors.society}
      />
      <TextField label={t('operator.adminEmail')} type="email" inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} error={errors.email} />
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" loading={busy}>
        {t('societyProfile.createInvite')}
      </Button>
      {link && (
        <Alert tone="success" title={t('societyProfile.inviteCreated', { email: link.email })}>
          <p>{t('operator.passOn', { society: link.society, date: formatDate(link.expires_at, language) })}</p>
          <p className="my-2 break-all font-mono text-sm">{link.url}</p>
          <CopyButton text={link.url} label={t('common.copyLink')} />
        </Alert>
      )}
    </form>
  )
}

function Invitation({ item, onChanged }: { item: InvitationForOperator; onChanged: (items: InvitationForOperator[]) => void }) {
  const { t, language } = useI18n()
  const date = formatDate(item.status === 'used' ? (item.used_at ?? item.created_at) : item.expires_at, language)
  return (
    <li className="space-y-1 py-4">
      <p className="font-semibold">{item.society}</p>
      <p className="break-all text-sm">{item.email}</p>
      <StatusText tone={TONE[item.status]}>{t(`operator.invitation.${item.status}`, { date })}</StatusText>
      <p className="text-sm text-muted">{t(item.invited_by_society ? 'operator.invitedBySociety' : 'operator.invitedByTeam', { date: formatDate(item.created_at, language) })}</p>
      {item.status === 'active' && (
        <ConfirmAction flush label={t('operator.revoke')} explain={t('operator.revokeExplain')} action={async () => onChanged(await api.revokeInvitation(item.id))} onDone={() => undefined} />
      )}
    </li>
  )
}

const load = () => Promise.all([api.operatorSocieties(), api.operatorInvitations()])

/** Societies and the links with which their administrators join. */
export function SocietiesPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(load)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [societies, invitations] = data
  const open = invitations.filter((item) => item.status === 'active')
  const earlier = invitations.filter((item) => item.status !== 'active')
  const changed = (items: InvitationForOperator[]) => setData([societies, items])
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('operator.societiesTitle')} subtitle={t('operator.societiesHint')} />
      <Section title={t('operator.addSociety')} description={t('operator.addSocietyHint')}>
        <AddSociety onAdded={(items) => setData([items, invitations])} />
      </Section>
      {societies.length > 0 && (
        <Section title={t('operator.inviteAdmin')} description={t('operator.inviteAdminHint')}>
          <Invite societies={societies} onInvited={reload} />
        </Section>
      )}
      <Section title={t('operator.openLinks')}>
        {open.length === 0 ? (
          <p className="text-muted">{t('operator.noOpenLinks')}</p>
        ) : (
          <RowList>
            {open.map((item) => (
              <Invitation key={item.id} item={item} onChanged={changed} />
            ))}
          </RowList>
        )}
      </Section>
      {earlier.length > 0 && (
        <Disclosure title={`${t('operator.earlierLinks')} (${earlier.length})`}>
          <ul className="divide-y divide-sand-300">
            {earlier.map((item) => (
              <Invitation key={item.id} item={item} onChanged={changed} />
            ))}
          </ul>
        </Disclosure>
      )}
      <Section title={t('operator.societies')}>
        {societies.length === 0 ? (
          <EmptyState title={t('operator.noSocieties')} />
        ) : (
          <RowList>
            {societies.map((item) => (
              <li key={item.id} className="py-3">
                <p className="font-semibold">{item.society_name}</p>
                <p className="text-sm text-muted">{[item.address, item.city, item.state].join(', ')}</p>
                <p className="text-sm">{t('operator.societyNumbers', { administrators: item.administrators, homes: item.homes })}</p>
              </li>
            ))}
          </RowList>
        )}
      </Section>
    </div>
  )
}
