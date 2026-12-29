import { useState, type FormEvent } from 'react'
import { CopyButton } from '@/components/ShareButtons'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { HELPER_RIGHTS, NO_RIGHTS } from '@/office/rights'
import { RightsFields } from '@/office/RightsFields'
import { api } from '@/services/api'
import type { HelperInvited, OfficeHelper } from '@/types/api'
import { formatDate } from '@/utils/money'
import { emailOnlySchema } from '@/utils/validation'

type Update = (helpers: OfficeHelper[]) => void

const TONE: Record<OfficeHelper['status'], StatusTone> = {
  invited: 'neutral',
  expired: 'neutral',
  pending: 'warning',
  active: 'success',
  rejected: 'neutral',
  revoked: 'neutral',
}

function RightsText({ helper }: { helper: OfficeHelper }) {
  const { t } = useI18n()
  const names = HELPER_RIGHTS.filter((right) => helper.rights[right]).map((right) => t(`helpers.right.${right}`))
  return <p className="text-sm">{names.length > 0 ? names.join(' · ') : t('helpers.noRight')}</p>
}

function Facts({ helper }: { helper: OfficeHelper }) {
  const { t, language } = useI18n()
  const date = formatDate((helper.status === 'invited' ? helper.expires_at : (helper.decided_at ?? helper.joined_at)) ?? helper.invited_at, language)
  return (
    <div>
      <p className="text-lg font-semibold">{helper.name}</p>
      <p className="break-all text-sm text-muted">{helper.email}</p>
      <StatusText tone={TONE[helper.status]}>{t(`helpers.status.${helper.status}`, { date })}</StatusText>
      {helper.note && <p className="text-sm">{helper.note}</p>}
    </div>
  )
}

/** Somebody who used the invitation. Before the yes, this person sees nothing. */
function Waiting({ helper, onChanged }: { helper: OfficeHelper; onChanged: Update }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [rights, setRights] = useState(helper.rights)
  const [saysNo, setSaysNo] = useState(false)
  const answer = async (accept: boolean, note: string | null) => {
    const helpers = await run(() => api.answerHelper(helper.id, { accept, rights: accept ? rights : NO_RIGHTS, note }))
    if (helpers) onChanged(helpers)
  }
  return (
    <li className="space-y-4 py-4">
      <Facts helper={helper} />
      {saysNo ? (
        <ReasonForm
          label={t('helpers.why')}
          explain={t('helpers.rejectExplain', { name: helper.name })}
          button={t('helpers.reject')}
          danger
          busy={busy}
          error={error}
          onSubmit={(note) => void answer(false, note)}
          onCancel={() => setSaysNo(false)}
        />
      ) : (
        <>
          <RightsFields value={rights} onChange={setRights} />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void answer(true, null)} loading={busy}>
              {t('helpers.approve')}
            </Button>
            <Button variant="secondary" onClick={() => setSaysNo(true)} disabled={busy}>
              {t('helpers.reject')}
            </Button>
          </div>
        </>
      )}
    </li>
  )
}

/** Somebody who works in the office now. */
function Working({ helper, onChanged }: { helper: OfficeHelper; onChanged: Update }) {
  const { t } = useI18n()
  const { busy, error, setError, run } = useSubmit()
  const [open, setOpen] = useState<'rights' | 'end' | null>(null)
  const [rights, setRights] = useState(helper.rights)
  const finish = async (action: () => Promise<OfficeHelper[]>) => {
    const helpers = await run(action)
    if (!helpers) return
    setOpen(null)
    onChanged(helpers)
  }
  const show = (next: typeof open) => {
    setError(null)
    setRights(helper.rights)
    setOpen(next)
  }
  return (
    <li className="space-y-3 py-4">
      <Facts helper={helper} />
      {open !== 'rights' && <RightsText helper={helper} />}
      {open === 'rights' && (
        <div className="space-y-4">
          <RightsFields value={rights} onChange={setRights} />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void finish(() => api.changeHelperRights(helper.id, rights))} loading={busy}>
              {t('common.save')}
            </Button>
            <Button variant="secondary" onClick={() => show(null)} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
      {open === 'end' && (
        <ReasonForm
          label={t('helpers.why')}
          explain={t('helpers.endExplain', { name: helper.name })}
          button={t('helpers.end')}
          danger
          busy={busy}
          error={error}
          onSubmit={(reason) => void finish(() => api.endHelper(helper.id, reason))}
          onCancel={() => show(null)}
        />
      )}
      {open === null && (
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => show('rights')}>
            {t('helpers.changeRights')}
          </Button>
          <Button variant="ghost" onClick={() => show('end')}>
            {t('helpers.end')}
          </Button>
        </div>
      )}
    </li>
  )
}

function InviteForm({ onInvited }: { onInvited: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [rights, setRights] = useState(NO_RIGHTS)
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({})
  const [created, setCreated] = useState<HelperInvited | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const address = emailOnlySchema.safeParse({ email })
    const next = {
      name: name.trim().length >= 2 ? undefined : t('validation.nameLength'),
      email: address.success ? undefined : t('validation.emailInvalid'),
    }
    setErrors(next)
    if (next.name || !address.success) return
    const result = await run(() => api.inviteHelper({ name: name.trim(), email: address.data.email, rights }))
    if (!result) return
    setCreated(result)
    setName('')
    setEmail('')
    setRights(NO_RIGHTS)
    onInvited()
  }
  return (
    <div className="space-y-5">
      {created && (
        <Alert tone="success" title={t('societyProfile.inviteCreated', { email: created.helper.email })}>
          <p>{t('societyProfile.inviteShareOnce')}</p>
          <p className="my-2 break-all font-mono text-sm">{created.invitation_url}</p>
          <CopyButton text={created.invitation_url} label={t('common.copyLink')} />
        </Alert>
      )}
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextField label={t('helpers.name')} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} error={errors.name} />
        <TextField label={t('fields.email')} type="email" inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} error={errors.email} />
        <RightsFields value={rights} onChange={setRights} />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy}>
          {t('societyProfile.createInvite')}
        </Button>
      </form>
    </div>
  )
}

/** Administrator: people who help in the society's office, and what each of them may do. */
export function HelpersPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(api.officeHelpers)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const having = (...statuses: OfficeHelper['status'][]) => data.filter((helper) => statuses.includes(helper.status))
  const waiting = having('pending')
  const working = having('active')
  const invited = having('invited')
  const earlier = having('expired', 'rejected', 'revoked')
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('helpers.title')} subtitle={t('helpers.hint')} />
      {waiting.length > 0 && (
        <Section title={t('helpers.waiting')} description={t('helpers.waitingHint')}>
          <RowList>
            {waiting.map((helper) => (
              <Waiting key={helper.id} helper={helper} onChanged={setData} />
            ))}
          </RowList>
        </Section>
      )}
      <Section title={t('helpers.working')}>
        {working.length === 0 ? (
          <EmptyState title={t('helpers.none')} description={t('helpers.noneHint')} />
        ) : (
          <RowList>
            {working.map((helper) => (
              <Working key={helper.id} helper={helper} onChanged={setData} />
            ))}
          </RowList>
        )}
      </Section>
      {invited.length > 0 && (
        <Section title={t('societyProfile.pending')}>
          <RowList>
            {invited.map((helper) => (
              <li key={helper.id} className="space-y-2 py-4">
                <Facts helper={helper} />
                <RightsText helper={helper} />
                <ConfirmAction
                  flush
                  label={t('helpers.takeBack')}
                  explain={t('helpers.takeBackExplain')}
                  action={async () => setData(await api.endHelper(helper.id, null))}
                  onDone={() => undefined}
                />
              </li>
            ))}
          </RowList>
        </Section>
      )}
      <Section title={t('helpers.invite')} description={t('helpers.inviteHint')}>
        <InviteForm onInvited={reload} />
      </Section>
      {earlier.length > 0 && (
        <Disclosure title={t('helpers.earlier')}>
          <ul className="divide-y divide-sand-300">
            {earlier.map((helper) => (
              <li key={helper.id} className="py-3">
                <Facts helper={helper} />
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
