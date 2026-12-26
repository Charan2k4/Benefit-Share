import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, Section, SectionHeader } from '@/components/ui/Section'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { HouseholdSociety } from '@/types/api'

function YesNo({ question, hint, answer, onChanged }: { question: string; hint: string; answer: (accept: boolean) => Promise<unknown>; onChanged: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const send = async (accept: boolean) => {
    if (await run(() => answer(accept))) onChanged()
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{question}</p>
        <p className="text-sm text-muted">{hint}</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void send(true)} loading={busy}>
          {t('common.yes')}
        </Button>
        <Button variant="secondary" onClick={() => void send(false)} disabled={busy}>
          {t('common.no')}
        </Button>
      </div>
    </li>
  )
}

interface Props {
  view: HouseholdSociety
  onChanged: () => void
}

/** What the society wants to know from this household. Nothing when there is no question. */
export function SocietyQuestions({ view, onChanged }: Props) {
  const { t } = useI18n()
  const society = view.society ?? ''
  const people = view.workers.filter((link) => link.status === 'waiting_household')
  const invited = view.status === 'waiting_household'
  if (!invited && people.length === 0) return null
  return (
    <Section title={t('mySociety.asks')}>
      <RowList>
        {invited && <YesNo question={t('mySociety.askHome', { society })} hint={t('mySociety.askHomeHint')} answer={api.answerSociety} onChanged={onChanged} />}
        {people.map((link) => (
          <YesNo
            key={link.id}
            question={t('mySociety.askWorker', { worker: link.worker })}
            hint={t('mySociety.askWorkerHint', { society })}
            answer={(accept) => api.answerSocietyWorker(link.id, accept)}
            onChanged={onChanged}
          />
        ))}
      </RowList>
    </Section>
  )
}

/** On the profile page: whether the home belongs to a society, and what the society knows. */
export function MySociety({ view, onChanged }: Props) {
  const { t } = useI18n()
  if (!view.society || !view.status || view.status === 'waiting_household') return null
  const known = view.workers.filter((link) => link.status === 'confirmed')
  return (
    <Block>
      <SectionHeader title={t('mySociety.title')} />
      <StatusText tone={view.status === 'confirmed' ? 'success' : 'warning'} className="text-base">
        {t(`mySociety.${view.status}`, { society: view.society })}
      </StatusText>
      {view.place && <p className="text-muted">{view.place}</p>}
      {known.length > 0 && (
        <div className="mt-4 space-y-2">
          <p>{t('mySociety.knows')}</p>
          <ul className="space-y-2">
            {known.map((link) => (
              <li key={link.id} className="border-l-4 border-sand-300 pl-3">
                <p className="font-medium">{link.worker}</p>
                <ConfirmAction flush label={t('workHome.end')} action={() => api.endSocietyWorker(link.id)} onDone={onChanged} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Block>
  )
}
