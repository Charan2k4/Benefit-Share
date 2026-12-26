import { ButtonLink } from '@/components/ui/Button'
import { Block, RowList, Section } from '@/components/ui/Section'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { ExternalLink } from '@/components/ui/ExternalLink'
import { RowLink } from '@/components/ui/RowLink'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import type { SchemeGroup, SchemeSummary } from '@/types/api'

const QUESTIONS = '/worker/help/questions'
const GROUPS: readonly SchemeGroup[] = ['health', 'pension', 'financial', 'education', 'housing', 'other']

function SchemeRow({ scheme }: { scheme: SchemeSummary }) {
  const { t } = useI18n()
  return (
    <li>
      <RowLink to={`/worker/help/schemes/${scheme.slug}`} title={scheme.name}>
        <span className="block">{scheme.purpose}</span>
        {scheme.needs_check && <span className="block text-terracotta-800">{t('schemes.needsCheck')}</span>}
        {scheme.reason && <span className="block text-ink">{t('schemes.needs', { reason: scheme.reason })}</span>}
        {scheme.application && (
          <StatusText tone={scheme.application.status === 'approved' ? 'success' : 'warning'}>{t(`application.line.${scheme.application.status}`)}</StatusText>
        )}
      </RowLink>
    </li>
  )
}

function Rows({ schemes }: { schemes: SchemeSummary[] }) {
  return (
    <RowList>
      {schemes.map((scheme) => (
        <SchemeRow key={scheme.slug} scheme={scheme} />
      ))}
    </RowList>
  )
}

/** Schemes the worker has written something down about: what is open comes first. */
function MySchemes({ schemes }: { schemes: SchemeSummary[] }) {
  const { t } = useI18n()
  const mine = schemes.filter((scheme) => scheme.application)
  if (mine.length === 0) return null
  return (
    <Section title={t('schemes.mine')}>
      <Rows schemes={mine} />
    </Section>
  )
}

/** All schemes by subject. Each subject opens when tapped. */
function ByGroup({ schemes }: { schemes: SchemeSummary[] }) {
  const { t } = useI18n()
  return (
    <div>
      {GROUPS.map((group) => {
        const found = schemes.filter((scheme) => scheme.group === group)
        return (
          found.length > 0 && (
            <Disclosure key={group} title={t(`schemes.group.${group}`)} summary={t('schemes.count', { count: found.length })}>
              <ul className="-my-3 divide-y divide-sand-200">
                {found.map((scheme) => (
                  <SchemeRow key={scheme.slug} scheme={scheme} />
                ))}
              </ul>
            </Disclosure>
          )
        )
      })}
    </div>
  )
}

function SchemeList({ language }: { language: string }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.schemes(language))
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  if (data.length === 0) return <EmptyState title={t('schemes.none')} description={t('schemes.noneHint')} />

  const answered = data.some((scheme) => scheme.match !== null)
  if (!answered) {
    return (
      <>
        <Block>
          <h2 className="text-xl font-semibold">{t('schemes.askTitle')}</h2>
          <p className="mt-1 text-muted">{t('schemes.askHint')}</p>
          <ButtonLink to={QUESTIONS} size="lg" className="mt-4 w-full sm:w-auto">
            {t('schemes.start')}
          </ButtonLink>
        </Block>
        <MySchemes schemes={data} />
        <Section title={t('schemes.all')}>
          <ByGroup schemes={data} />
        </Section>
      </>
    )
  }

  const group = (match: SchemeSummary['match']) => data.filter((scheme) => scheme.match === match)
  return (
    <>
      <div>
        <p className="text-muted">{t('schemes.onlyHint')}</p>
        <ButtonLink to={QUESTIONS} variant="secondary" className="mt-3">
          {t('schemes.changeAnswers')}
        </ButtonLink>
      </div>
      <MySchemes schemes={data} />
      {(['suits', 'maybe'] as const).map(
        (match) =>
          group(match).length > 0 && (
            <Section key={match} title={t(`schemes.${match}`)}>
              <Rows schemes={group(match)} />
            </Section>
          ),
      )}
      <div className="space-y-3">
        {(['have', 'not_now'] as const).map(
          (match) =>
            group(match).length > 0 && (
              <Disclosure key={match} title={`${t(`schemes.${match}`)} (${group(match).length})`}>
                <ul className="-my-3 divide-y divide-sand-200">
                  {group(match).map((scheme) => (
                    <SchemeRow key={scheme.slug} scheme={scheme} />
                  ))}
                </ul>
              </Disclosure>
            ),
        )}
      </div>
      <Section title={t('schemes.all')}>
        <ByGroup schemes={data} />
      </Section>
    </>
  )
}

/** Worker: government schemes, the ones that may suit first. */
export function SchemesPage() {
  const { t, language } = useI18n()
  return (
    <div className="max-w-3xl space-y-7">
      <PageTitle title={t('help.schemes')} backTo="/worker/help" />
      <SchemeList key={language} language={language} />
      <Section title={t('schemes.more')}>
        <p>{t('schemes.myState')}</p>
        <ExternalLink href="https://www.myscheme.gov.in">{t('schemes.myScheme')}</ExternalLink>
      </Section>
    </div>
  )
}
