import { useState, type FormEvent } from 'react'
import { QrCode } from '@/components/QrCode'
import { CopyButton, WhatsAppLink } from '@/components/ShareButtons'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, RowList, Section, SectionHeader } from '@/components/ui/Card'
import { Choices } from '@/components/ui/Choices'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { Switch } from '@/components/ui/Switch'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { PassportView } from '@/passport/PassportView'
import { api } from '@/services/api'
import type { NewPassportShare, PassportShare, ShareDays } from '@/types/api'
import { publicAppUrl } from '@/utils/env'
import { formatDate } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

const passportLink = (token: string) => `${publicAppUrl()}/passport/${token}`

/** The new link. It is on the screen only now: the server keeps just a fingerprint of it. */
function NewLink({ share, onAnother }: { share: NewPassportShare; onAnother: () => void }) {
  const { t, language } = useI18n()
  const link = passportLink(share.token)
  const date = formatDate(share.expires_at, language)
  return (
    <div className="space-y-4">
      <div role="status">
        <p className="text-xl font-bold">{t('passport.ready')}</p>
        <p>{t('passport.readyHint', { date })}</p>
      </div>
      <WhatsAppLink message={t('passport.message', { link, date })} label={t('passport.whatsapp')} />
      <CopyButton text={link} label={t('common.copyLink')} />
      <p className="rounded-xl bg-sand-100 p-3 text-sm [overflow-wrap:anywhere]">{link}</p>
      <QrCode text={link} label={t('passport.qr')} />
      <Button variant="secondary" onClick={onAnother}>
        {t('passport.another')}
      </Button>
    </div>
  )
}

const DAYS = ['1', '7', '30'] as const

function ShareForm({ withSalary, onSalary, onMade }: { withSalary: boolean; onSalary: (on: boolean) => void; onMade: (share: NewPassportShare) => void }) {
  const { t } = useI18n()
  const [days, setDays] = useState<(typeof DAYS)[number]>('7')
  const [person, setPerson] = useState('')
  const { busy, error, run } = useSubmit()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const share = await run(() => api.sharePassport({ days: Number(days) as ShareDays, include_salary: withSalary, shared_with: blankToNull(person) }))
    if (share) onMade(share)
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Choices label={t('passport.days')} options={DAYS.map((value) => ({ value, label: t(`passport.days.${value}`) }))} value={days} onChange={setDays} />
      <Switch label={t('passport.salarySwitch')} hint={t('passport.salaryHint')} checked={withSalary} onChange={onSalary} />
      <TextField label={t('passport.for')} hint={t('passport.forHint')} optional maxLength={100} value={person} onChange={(event) => setPerson(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" size="lg" loading={busy} className="w-full sm:w-auto">
        {t('passport.make')}
      </Button>
    </form>
  )
}

function LinkRow({ share, onStopped }: { share: PassportShare; onStopped: () => void }) {
  const { t, language } = useI18n()
  return (
    <li className="space-y-1 py-4">
      <p className="font-semibold">
        {share.shared_with ? t('passport.linkFor', { name: share.shared_with }) : t('passport.linkFrom', { date: formatDate(share.created_at, language) })}
      </p>
      <StatusText tone={share.works ? 'success' : 'neutral'}>
        {share.works ? t('passport.linkWorks', { date: formatDate(share.expires_at, language) }) : t('passport.linkOver')}
      </StatusText>
      {share.includes_salary && <p className="text-sm">{t('passport.linkSalary')}</p>}
      <p className="text-sm text-muted">{t('passport.linkViews', { count: share.views })}</p>
      {share.works && <ConfirmAction flush label={t('passport.stop')} action={() => api.stopPassportShare(share.id)} onDone={onStopped} />}
    </li>
  )
}

function Preview({ withSalary }: { withSalary: boolean }) {
  const { data, error, loading, reload } = useAsync(() => api.passport(withSalary))
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return <PassportView passport={data} />
}

const load = () => Promise.all([api.passport(false), api.passportShares()])

/** Worker: the Employment Passport, links to it, and who may open them. */
export function PassportPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(load)
  const [withSalary, setWithSalary] = useState(false)
  const [made, setMade] = useState<NewPassportShare | null>(null)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [passport, shares] = data
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('passport.title')} subtitle={t('passport.hint')} backTo="/worker/help" />
      {passport.jobs.length === 0 ? (
        <EmptyState title={t('passport.none')} description={t('passport.noneHint')} />
      ) : (
        <Card>
          <SectionHeader title={t('passport.share')} />
          {made ? (
            <NewLink share={made} onAnother={() => setMade(null)} />
          ) : (
            <ShareForm
              withSalary={withSalary}
              onSalary={setWithSalary}
              onMade={(share) => {
                setMade(share)
                reload()
              }}
            />
          )}
        </Card>
      )}
      <Section title={t('passport.preview')}>
        <Preview key={String(withSalary)} withSalary={withSalary} />
      </Section>
      {shares.length > 0 && (
        <Section title={t('passport.links')}>
          <RowList>
            {shares.map((share) => (
              <LinkRow key={share.id} share={share} onStopped={reload} />
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
