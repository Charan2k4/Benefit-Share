import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { RowLink } from '@/components/ui/RowLink'
import { RowList, Section } from '@/components/ui/Section'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { PaperSwitch } from '@/help/PaperSwitch'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Paper, PaperKind } from '@/types/api'
import { todayIso } from '@/utils/money'

/** Most needed first. */
const PAPERS: readonly PaperKind[] = [
  'aadhaar',
  'aadhaar_phone',
  'bank_passbook',
  'ration_card',
  'eshram_card',
  'pan',
  'voter_id',
  'address_proof',
  'photo',
  'income_certificate',
  'birth_certificate',
  'mother_child_card',
]
/** Papers that have to be made again after some time. */
const EXPIRES: ReadonlySet<PaperKind> = new Set(['income_certificate'])

function ValidUntil({ paper, onChanged }: { paper: Paper; onChanged: (validUntil: string | null) => void }) {
  const { t } = useI18n()
  const { error, run } = useSubmit()
  const change = async (value: string) => {
    const saved = await run(() => api.savePaper(paper.kind, value || null))
    if (saved) onChanged(saved.valid_until)
  }
  return (
    <div className="max-w-xs space-y-1 pb-2 pl-9">
      <TextField label={t('papers.validUntil')} type="date" optional value={paper.valid_until ?? ''} onChange={(event) => void change(event.target.value)} />
      {paper.valid_until && paper.valid_until < todayIso() && <StatusText tone="error">{t('papers.expired')}</StatusText>}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  )
}

function PaperList({ saved }: { saved: Paper[] }) {
  const { t } = useI18n()
  const [papers, setPapers] = useState(saved)
  // Several papers can be ticked before the first answer is back, so every change starts from the newest list.
  const change = (kind: PaperKind, paper: Paper | null) =>
    setPapers((now) => [...now.filter((item) => item.kind !== kind), ...(paper ? [paper] : [])])
  return (
    <RowList>
      {PAPERS.map((kind) => {
        const paper = papers.find((item) => item.kind === kind)
        return (
          <li key={kind} className="py-1">
            <PaperSwitch
              kind={kind}
              label={t(`papers.${kind}`)}
              have={Boolean(paper)}
              onChanged={(have) => change(kind, have ? { kind, valid_until: null } : null)}
            />
            {paper && EXPIRES.has(kind) && <ValidUntil paper={paper} onChanged={(valid_until) => change(kind, { kind, valid_until })} />}
          </li>
        )
      })}
    </RowList>
  )
}

/** Worker: which papers there are at home, copies of them, and a volunteer for the missing ones. */
export function PapersPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(api.papers)
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('papers.title')} subtitle={t('papers.hint')} backTo="/worker/help" />
      <RowList>
        <li>
          <RowLink to="/worker/help/copies" title={t('files.title')}>
            {t('files.linkHint')}
          </RowLink>
        </li>
        <li>
          <RowLink to="/worker/help/paper-help" title={t('help.paperHelp')}>
            {t('help.paperHelpHint')}
          </RowLink>
        </li>
      </RowList>
      <Section title={t('papers.have')} description={t('papers.private')}>
        {loading && !data ? <Spinner /> : error || !data ? <LoadError error={error!} onRetry={reload} /> : <PaperList saved={data} />}
      </Section>
    </div>
  )
}
