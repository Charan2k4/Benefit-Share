import { useState } from 'react'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { RowList } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { ReplacementRequest } from '@/types/api'
import { householdName } from '@/utils/format'
import { formatDate, formatDays } from '@/utils/money'

/** The API writes this when the agency gives no reason of its own. */
const NO_OWN_REASON = 'On leave'

function RequestText({ request }: { request: ReplacementRequest }) {
  const { t, language } = useI18n()
  const { needed_from: from, needed_until: until } = request
  return (
    <div>
      <p className="text-lg font-semibold">
        {t(request.stand_in ? 'agency.standInNeeded' : 'agency.replacementFor', { household: householdName(request.household), worker: request.worker_name })}
      </p>
      <p>{request.work_description}</p>
      {from && <p>{until ? formatDays(from, until, language) : t('agency.neededFrom', { date: formatDate(from, language) })}</p>}
      {request.reason !== NO_OWN_REASON && <p className="text-muted">{t('employment.endedReason', { reason: request.reason })}</p>}
    </div>
  )
}

/** Somebody else is needed: the agency suggests a worker or says that it cannot help. */
function OpenRequest({ request, onDone }: { request: ReplacementRequest; onDone: () => void }) {
  const { t, language } = useI18n()
  const [refusing, setRefusing] = useState(false)
  const { busy, error, run } = useSubmit()
  const refuse = async (reason: string | null) => {
    if (await run(() => api.refuseReplacement(request.id, reason))) onDone()
  }
  const names = new Intl.ListFormat(language, { type: 'conjunction' }).format(request.offered_to)
  return (
    <li className="space-y-3 py-4">
      <RequestText request={request} />
      {request.offered_to.length > 0 && <StatusText tone="warning">{t('agency.offeredTo', { names })}</StatusText>}
      {refusing ? (
        <ReasonForm
          label={t('common.reason')}
          explain={request.requested_by === 'household' ? t('agency.refuseHint') : undefined}
          button={t(request.requested_by === 'household' ? 'agency.refuse' : 'agency.stopLooking')}
          busy={busy}
          error={error}
          onSubmit={(r) => void refuse(r)}
          onCancel={() => setRefusing(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-3">
          <ButtonLink to={`/agency/placements?replaces=${request.id}`}>{t('agency.offerWorker')}</ButtonLink>
          <Button variant="secondary" onClick={() => setRefusing(true)}>
            {t(request.requested_by === 'household' ? 'agency.refuse' : 'agency.stopLooking')}
          </Button>
        </div>
      )}
    </li>
  )
}

const load = () => Promise.all([api.agencyReplacements(), api.agencyReplacements(true)])

/** Homes that need somebody else, for good or only during a leave. */
export function AgencyReplacementsPage() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(load)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [open, closed] = data
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('nav.replacements')} subtitle={t('agency.replacementsHint')} />
      {open.length === 0 ? (
        <EmptyState title={t('agency.noReplacements')} description={t('agency.noReplacementsHint')} />
      ) : (
        <RowList>
          {open.map((request) => (
            <OpenRequest key={request.id} request={request} onDone={reload} />
          ))}
        </RowList>
      )}
      {closed.length > 0 && (
        <Disclosure title={t('agency.earlierReplacements')}>
          <ul className="-my-4 divide-y divide-sand-300">
            {closed.map((request) => (
              <li key={request.id} className="py-4">
                <RequestText request={request} />
                <StatusText tone={request.status === 'filled' ? 'success' : 'neutral'}>
                  {request.filled_by ? t('agency.filledBy', { worker: request.filled_by }) : t(`agency.request.${request.status === 'cancelled' ? 'cancelled' : 'closed'}`)}{' '}
                  {request.closed_at && formatDate(request.closed_at, language)}
                </StatusText>
                {request.close_note && <p className="text-sm text-muted">{request.close_note}</p>}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
