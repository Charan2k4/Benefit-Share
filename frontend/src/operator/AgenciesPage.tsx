import { useState } from 'react'
import { EmptyState } from '@/components/ui/EmptyState'
import { SelectField } from '@/components/ui/Field'
import { PhoneLink } from '@/components/ui/PhoneLink'
import { RowList } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { Decide, Facts } from '@/operator/parts'
import { api } from '@/services/api'
import type { ApplicationToCheck } from '@/types/api'
import { formatDate } from '@/utils/money'

const STATUSES: readonly ApplicationToCheck['status'][] = ['pending', 'approved', 'rejected', 'withdrawn']

function Application({ item, onDone }: { item: ApplicationToCheck; onDone: () => void }) {
  const { t, language } = useI18n()
  const society = item.kind === 'society'
  return (
    <li className="space-y-4 py-5">
      <div>
        <h2 className="text-lg font-semibold">{item.organisation_name}</h2>
        <StatusText tone={item.status === 'pending' ? 'warning' : item.status === 'approved' ? 'success' : 'neutral'}>{t(`operator.status.${item.status}`)}</StatusText>
      </div>
      <Facts
        rows={[
          [t('operator.wants'), t(society ? 'roles.society_admin' : 'roles.staffing_agency')],
          [t('operator.applicant'), item.applicant_name],
          [t('fields.email'), item.applicant_email],
          [t('fields.phone'), <PhoneLink key="phone" phone={item.contact_phone} />],
          [t('fields.city'), [item.address, item.city, item.state].filter(Boolean).join(', ')],
          [t('fields.serviceAreas'), item.service_areas],
          [t('fields.gst'), item.gst_number],
          [t('operator.message'), item.message],
          [t('waiting.sent'), formatDate(item.created_at, language)],
          [t('operator.answered'), item.decided_at && formatDate(item.decided_at, language)],
          [t('operator.reasonGiven'), item.decision_note],
        ]}
      />
      {item.status === 'pending' && (
        <Decide
          name={item.organisation_name}
          approveExplain={t('operator.approveAgency', { person: item.applicant_name })}
          rejectExplain={t('operator.rejectAgency')}
          send={async (decision) => {
            await api.decideApplication(item.id, decision)
            onDone()
          }}
        />
      )}
    </li>
  )
}

function List({ status }: { status: ApplicationToCheck['status'] }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.applicationsToCheck(status))
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  if (data.length === 0) return <EmptyState title={t(status === 'pending' ? 'operator.nobodyWaits' : 'operator.nothingHere')} />
  return (
    <RowList>
      {data.map((item) => (
        <Application key={item.id} item={item} onDone={reload} />
      ))}
    </RowList>
  )
}

/** Staffing agencies that want to join, and what was answered earlier. */
export function AgenciesPage() {
  const { t } = useI18n()
  const [status, setStatus] = useState<ApplicationToCheck['status']>('pending')
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('operator.agencies')} subtitle={t('operator.agenciesHint')} />
      <SelectField
        label={t('operator.show')}
        value={status}
        onChange={(event) => setStatus(event.target.value as ApplicationToCheck['status'])}
        options={STATUSES.map((value) => ({ value, label: t(`operator.status.${value}`) }))}
      />
      <List key={status} status={status} />
    </div>
  )
}
