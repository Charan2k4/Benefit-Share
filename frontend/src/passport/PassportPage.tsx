import { Printer } from 'lucide-react'
import { useState } from 'react'
import { QrCode } from '@/components/QrCode'
import { CopyButton, WhatsAppLink } from '@/components/ShareButtons'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Choices, ManyChoices } from '@/components/ui/Choices'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
import { Block, RowList, Section, SectionHeader } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { Switch } from '@/components/ui/Switch'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { PassportView } from '@/passport/PassportView'
import { printPage } from '@/phone/phoneApp'
import { api } from '@/services/api'
import type { NewPassportShare, Passport, PassportChoice, PassportSection, PassportShare, ShareDays } from '@/types/api'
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
        <p className="text-xl font-semibold">{t('passport.ready')}</p>
        <p>{t('passport.readyHint', { date })}</p>
      </div>
      <WhatsAppLink message={t('passport.message', { link, date })} label={t('passport.whatsapp')} />
      <CopyButton text={link} label={t('common.copyLink')} />
      <p className="rounded-lg bg-sand-100 p-3 text-sm [overflow-wrap:anywhere]">{link}</p>
      <QrCode text={link} label={t('passport.qr')} />
      <Button variant="secondary" onClick={onAnother}>
        {t('passport.another')}
      </Button>
    </div>
  )
}

const DAYS = ['1', '7', '30'] as const
const SECTIONS: readonly PassportSection[] = ['location', 'about', 'attendance']

/** Step 1: only what the worker ticks here is shown. Nothing is ticked before. */
function ChooseParts({ passport, choice, onChange, onNext }: { passport: Passport; choice: PassportChoice; onChange: (choice: PassportChoice) => void; onNext: () => void }) {
  const { t } = useI18n()
  const [missing, setMissing] = useState(false)
  // Something that is empty in the profile cannot be shown.
  const sections = SECTIONS.filter((part) => part === 'attendance' || passport[part])
  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault()
        setMissing(choice.job_ids.length === 0)
        if (choice.job_ids.length > 0) onNext()
      }}
    >
      <ManyChoices
        label={t('passport.whichJobs')}
        options={passport.jobs.map((job) => ({ value: job.id, label: `${job.household}: ${job.work_description}` }))}
        value={choice.job_ids}
        onChange={(job_ids) => onChange({ ...choice, job_ids })}
        error={missing && choice.job_ids.length === 0 ? t('passport.jobMissing') : undefined}
      />
      <ManyChoices
        label={t('passport.whatElse')}
        optional
        options={sections.map((value) => ({ value, label: t(`passport.section.${value}`) }))}
        value={choice.sections}
        onChange={(chosen) => onChange({ ...choice, sections: chosen })}
      />
      <Switch label={t('passport.salarySwitch')} hint={t('passport.salaryHint')} checked={choice.include_salary} onChange={(include_salary) => onChange({ ...choice, include_salary })} />
      <Button type="submit" size="lg" className="w-full sm:w-auto">
        {t('passport.look')}
      </Button>
    </form>
  )
}

/** Step 2: exactly what the other person will see. Then for how long, and the link. */
function CheckAndShare({ choice, onBack, onMade }: { choice: PassportChoice; onBack: () => void; onMade: (share: NewPassportShare) => void }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.previewPassport(choice))
  const [days, setDays] = useState<(typeof DAYS)[number]>('7')
  const [person, setPerson] = useState('')
  const { busy, error: failed, run } = useSubmit()
  const make = async () => {
    const share = await run(() => api.sharePassport({ ...choice, days: Number(days) as ShareDays, shared_with: blankToNull(person) }))
    if (share) onMade(share)
  }
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return (
    <div className="space-y-5">
      <p className="font-semibold print:hidden">{t('passport.preview')}</p>
      <PassportView passport={data} />
      <div className="space-y-5 print:hidden">
        <Button variant="secondary" onClick={() => void printPage()} icon={<Printer className="size-5" aria-hidden />}>
          {t('common.print')}
        </Button>
        <Choices label={t('passport.days')} options={DAYS.map((value) => ({ value, label: t(`passport.days.${value}`) }))} value={days} onChange={setDays} />
        <TextField label={t('passport.for')} hint={t('passport.forHint')} optional maxLength={100} value={person} onChange={(event) => setPerson(event.target.value)} />
        {failed && <Alert tone="error">{failed}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button size="lg" onClick={() => void make()} loading={busy}>
            {t('passport.make')}
          </Button>
          <Button size="lg" variant="secondary" onClick={onBack} disabled={busy}>
            {t('review.change')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function LinkRow({ share, onStopped }: { share: PassportShare; onStopped: () => void }) {
  const { t, language } = useI18n()
  const date = (value: string) => formatDate(value, language)
  const parts = [t('passport.linkJobs', { count: share.jobs }), ...share.sections.map((part) => t(`passport.section.${part}`))]
  return (
    <li className="space-y-1 py-4">
      <p className="font-semibold">{share.shared_with ? t('passport.linkFor', { name: share.shared_with }) : t('passport.linkFrom', { date: date(share.created_at) })}</p>
      <StatusText tone={share.works ? 'success' : 'neutral'}>
        {share.works
          ? t('passport.linkWorks', { date: date(share.expires_at) })
          : share.revoked_at
            ? t('passport.linkStopped', { date: date(share.revoked_at) })
            : t('passport.linkEnded', { date: date(share.expires_at) })}
      </StatusText>
      <p className="text-sm">{parts.join(' · ')}</p>
      {share.includes_salary && <p className="text-sm">{t('passport.linkSalary')}</p>}
      <p className="text-sm text-muted">
        {t('passport.linkViews', { count: share.views })}
        {share.last_viewed_at && ` · ${t('files.lastOpened', { date: date(share.last_viewed_at) })}`}
      </p>
      {share.works && <ConfirmAction flush label={t('passport.stop')} action={() => api.stopPassportShare(share.id)} onDone={onStopped} />}
    </li>
  )
}

const load = () => Promise.all([api.passport(), api.passportShares()])

/** Worker: choose what to show, check it, make a link that ends by itself, and see who opened it. */
export function PassportPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(load)
  const [choice, setChoice] = useState<PassportChoice>({ job_ids: [], sections: [], include_salary: false })
  const [step, setStep] = useState<'choose' | 'check'>('choose')
  const [made, setMade] = useState<NewPassportShare | null>(null)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [passport, shares] = data
  return (
    <div className="max-w-3xl space-y-8">
      <div className="print:hidden">
        <PageTitle title={t('passport.title')} subtitle={t('passport.hint')} backTo="/worker/help" />
      </div>
      {passport.jobs.length === 0 ? (
        <EmptyState title={t('passport.none')} description={t('passport.noneHint')} />
      ) : (
        <Block className="print:border-0">
          <div className="print:hidden">
            <SectionHeader title={t('passport.share')} description={t('passport.shareHint')} />
          </div>
          {made ? (
            <NewLink
              share={made}
              onAnother={() => {
                setMade(null)
                setStep('choose')
              }}
            />
          ) : step === 'choose' ? (
            <ChooseParts passport={passport} choice={choice} onChange={setChoice} onNext={() => setStep('check')} />
          ) : (
            <CheckAndShare
              choice={choice}
              onBack={() => setStep('choose')}
              onMade={(share) => {
                setMade(share)
                reload()
              }}
            />
          )}
        </Block>
      )}
      <TextLink to="/worker/work-history" className="print:hidden">
        {t('jobs.add')}
      </TextLink>
      {shares.length > 0 && (
        <div className="print:hidden">
          <Section title={t('passport.links')}>
            <RowList>
              {shares.map((share) => (
                <LinkRow
                  key={share.id}
                  share={share}
                  onStopped={() => {
                    // The link at the top of the page may be the one that just stopped.
                    if (made?.id === share.id) {
                      setMade(null)
                      setStep('choose')
                    }
                    reload()
                  }}
                />
              ))}
            </RowList>
          </Section>
        </div>
      )}
    </div>
  )
}
