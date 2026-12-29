import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'

const SHOWN = 5

/** After the first questions: what may be relevant so far, how little it is based on, and the way on. */
export function FirstResult({ answered, left, onContinue, onFinish }: { answered: number; left: number; onContinue: () => void; onFinish: () => void }) {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.schemes(language))
  const relevant = (data ?? []).filter((scheme) => scheme.match === 'suits' || scheme.match === 'maybe').sort((a, b) => Number(b.match === 'suits') - Number(a.match === 'suits'))
  return (
    <div className="max-w-xl space-y-6">
      <PageTitle title={t('firstResult.title')} subtitle={t('firstResult.hint', { answered })} onBack={onContinue} />
      {loading && !data && <Spinner />}
      {error && !data && <LoadError error={error} onRetry={reload} />}
      {data && (
        <Section title={t('firstResult.found', { count: relevant.length })}>
          {relevant.length > 0 && (
            <RowList>
              {relevant.slice(0, SHOWN).map((scheme) => (
                <li key={scheme.slug} className="py-3">
                  <p className="font-semibold">{scheme.name}</p>
                  <p className="text-sm text-muted">{t(`match.${scheme.match as 'suits' | 'maybe'}`)}</p>
                </li>
              ))}
            </RowList>
          )}
          {relevant.length > SHOWN && <p className="text-sm text-muted">{t('firstResult.more', { count: relevant.length - SHOWN })}</p>}
        </Section>
      )}
      <ul className="list-disc space-y-1 pl-6">
        <li>{t('firstResult.better')}</li>
        <li>{t('firstResult.notNo')}</li>
        <li>{t('schemes.onlyHint')}</li>
      </ul>
      <div className="space-y-3">
        <Button size="lg" className="w-full" onClick={onContinue}>
          {t('firstResult.continue', { count: left })}
        </Button>
        <Button variant="secondary" size="lg" className="w-full" onClick={onFinish}>
          {t('firstResult.finish')}
        </Button>
      </div>
    </div>
  )
}
