import { CircleCheck, CircleHelp, CircleX } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, Section, SectionHeader } from '@/components/ui/Section'
import { Choices } from '@/components/ui/Choices'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { ExternalLink } from '@/components/ui/ExternalLink'
import { TextField } from '@/components/ui/Field'
import { PhoneLink } from '@/components/ui/PhoneLink'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { PaperSwitch } from '@/help/PaperSwitch'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { ApplicationNote, ApplicationStatus, SchemeDetail, SchemeMatch } from '@/types/api'
import { formatDate, todayIso } from '@/utils/money'
import { daysAgo } from '@/workdays/text'
import { blankToNull } from '@/utils/validation'

const MATCH_TONE: Record<SchemeMatch, StatusTone> = { suits: 'success', maybe: 'warning', have: 'success', not_now: 'neutral' }

/** Whether a condition fits, as a sign with words for screen readers. */
function Fits({ fits }: { fits: boolean | null }) {
  const { t } = useI18n()
  const [Icon, color, label] =
    fits === null
      ? [CircleHelp, 'text-terracotta-800', t('scheme.fitsUnknown')]
      : fits
        ? [CircleCheck, 'text-brand-600', t('scheme.fits')]
        : [CircleX, 'text-danger-700', t('scheme.fitsNot')]
  return <Icon role="img" aria-label={label} className={`mt-0.5 size-6 shrink-0 ${color}`} />
}

const STATUSES = ['planned', 'applied', 'papers_needed', 'approved', 'rejected'] as const
/** While something is still open, the app can remind the worker to ask again. */
const isOpen = (status: ApplicationStatus | null) => status === 'planned' || status === 'applied' || status === 'papers_needed'

function MyApplication({ slug, saved, onChanged }: { slug: string; saved: ApplicationNote | null; onChanged: (note: ApplicationNote | null) => void }) {
  const { t } = useI18n()
  const [status, setStatus] = useState<ApplicationStatus | null>(saved?.status ?? null)
  const [day, setDay] = useState(saved?.applied_on ?? '')
  const [note, setNote] = useState(saved?.note ?? '')
  const [remind, setRemind] = useState(saved?.follow_up_on ?? '')
  const [missing, setMissing] = useState(false)
  const [done, setDone] = useState(false)
  const { busy, error, run } = useSubmit()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setMissing(status === null)
    if (status === null) return
    const body = {
      status,
      applied_on: status === 'planned' ? null : day || null,
      note: blankToNull(note),
      // A day that has passed was already used for a reminder.
      follow_up_on: isOpen(status) && remind > todayIso() ? remind : null,
    }
    const result = await run(() => api.saveApplication(slug, body))
    if (result) {
      setDone(true)
      onChanged(result)
    }
  }
  const remove = () => {
    setStatus(null)
    setDay('')
    setNote('')
    setRemind('')
    setDone(false)
    onChanged(null)
  }
  return (
    <Block>
      <SectionHeader title={t('scheme.mine')} description={t('scheme.mineHint')} />
      <form onSubmit={submit} onChange={() => setDone(false)} noValidate className="space-y-4">
        <Choices
          label={t('application.where')}
          options={STATUSES.map((value) => ({ value, label: t(`application.${value}`) }))}
          value={status}
          onChange={setStatus}
          error={missing && status === null ? t('application.choose') : undefined}
          twoColumns
        />
        {status !== null && status !== 'planned' && (
          <TextField label={t('application.date')} type="date" optional max={todayIso()} value={day} onChange={(event) => setDay(event.target.value)} />
        )}
        {isOpen(status) && (
          <TextField
            label={t('application.remind')}
            hint={t('application.remindHint')}
            type="date"
            optional
            min={daysAgo(todayIso(), -1)}
            value={remind}
            onChange={(event) => setRemind(event.target.value)}
          />
        )}
        <TextField label={t('application.note')} hint={t('application.noteHint')} optional maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
        {error && <Alert tone="error">{error}</Alert>}
        {done && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={busy}>
          {t('common.save')}
        </Button>
      </form>
      {saved && (
        <div className="mt-3">
          <ConfirmAction flush label={t('application.remove')} action={() => api.deleteApplication(slug)} onDone={remove} />
        </div>
      )}
    </Block>
  )
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-2 pl-6">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

function SchemeView({ saved }: { saved: SchemeDetail }) {
  const { t, language } = useI18n()
  const [scheme, setScheme] = useState(saved)
  // Several papers can be ticked before the first answer is back, so every change starts from the newest state.
  const hasPaper = (kind: string, have: boolean) =>
    setScheme((now) => ({ ...now, documents: now.documents.map((paper) => (paper.kind === kind ? { ...paper, have } : paper)) }))
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={scheme.name} subtitle={scheme.official_name} backTo="/worker/help/schemes" />
      <div className="space-y-4" lang={scheme.language}>
        {scheme.language !== language && <p className="text-sm text-muted">{t('scheme.inEnglish')}</p>}
        <p className="text-lg font-medium">{scheme.purpose}</p>
        {scheme.match && (
          <StatusText tone={MATCH_TONE[scheme.match]} className="text-base">
            {t(`match.${scheme.match}`)}
          </StatusText>
        )}
        {scheme.needs_check && (
          <Alert tone="warning" title={t('scheme.checkFirst')}>
            {scheme.check_note ?? t('scheme.mayHaveChanged')}
          </Alert>
        )}
      </div>

      <Section title={t('scheme.benefits')}>
        <Bullets items={scheme.benefits} />
      </Section>

      <Section title={t('scheme.conditions')}>
        <ul className="space-y-3">
          {scheme.conditions.map((condition) => (
            <li key={condition.text} className="flex gap-3">
              {scheme.match && <Fits fits={condition.fits} />}
              <span className="min-w-0">{condition.text}</span>
            </li>
          ))}
        </ul>
        {scheme.match && <p className="text-sm text-muted">{t('schemes.onlyHint')}</p>}
      </Section>

      <Section title={t('scheme.papers')} description={t('scheme.havePaper')}>
        <RowList>
          {scheme.documents.map(({ text, kind, have }) => (
            <li key={text} className="py-1">
              {kind ? <PaperSwitch kind={kind} label={text} have={have} onChanged={(on) => hasPaper(kind, on)} /> : <p className="py-3 pl-9 font-medium">{text}</p>}
            </li>
          ))}
        </RowList>
      </Section>

      <Section title={t('scheme.steps')} description={scheme.apply_at ? t(`scheme.applyAt.${scheme.apply_at}`) : t('scheme.applyAt.unknown')}>
        <ol className="list-decimal space-y-2 pl-6">
          {scheme.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {scheme.notes.length > 0 && (
          <div>
            <h3 className="font-semibold">{t('scheme.notes')}</h3>
            <div className="mt-2">
              <Bullets items={scheme.notes} />
            </div>
          </div>
        )}
      </Section>

      <Section title={t('scheme.ask')}>
        <div className="flex flex-col items-start gap-2">
          {scheme.phones.map((phone) => (
            <PhoneLink key={phone} phone={phone} />
          ))}
          {scheme.apply_url && scheme.apply_url !== scheme.official_url && <ExternalLink href={scheme.apply_url}>{t('scheme.apply')}</ExternalLink>}
          <ExternalLink href={scheme.official_url}>{t('scheme.official')}</ExternalLink>
          <TextLink to="/worker/help/paper-help?kind=scheme">
            {t('paperHelp.fromScheme')}
          </TextLink>
          {(scheme.category === 'insurance' || scheme.category === 'pension') && (
            <TextLink to={`/worker/help/money-help?for=${scheme.category}`}>
              {t('aid.fromScheme')}
            </TextLink>
          )}
        </div>
      </Section>

      <MyApplication slug={scheme.slug} saved={scheme.application} onChanged={(application) => setScheme((now) => ({ ...now, application }))} />

      <Disclosure title={t('scheme.sources')} summary={t('scheme.checkedOn', { date: formatDate(scheme.last_verified_on, language) })}>
        <ul>
          {scheme.sources.map((source) => (
            <li key={source}>
              <ExternalLink href={source}>{new URL(source).hostname}</ExternalLink>
            </li>
          ))}
        </ul>
      </Disclosure>
    </div>
  )
}

function LoadScheme({ slug, language }: { slug: string; language: string }) {
  const { data, error, loading, reload } = useAsync(() => api.scheme(slug, language))
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return <SchemeView saved={data} />
}

/** Worker: one scheme with everything needed to apply, and the worker's own note about it. */
export function SchemePage() {
  const { language } = useI18n()
  const { slug = '' } = useParams()
  return <LoadScheme key={`${slug}-${language}`} slug={slug} language={language} />
}
