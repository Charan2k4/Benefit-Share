import { EmptyState } from '@/components/ui/EmptyState'
import { PhoneLink } from '@/components/ui/PhoneLink'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { Decide, Facts, WithReason } from '@/operator/parts'
import { api } from '@/services/api'
import type { VolunteerToCheck } from '@/types/api'
import { formatDate } from '@/utils/money'

type Update = (volunteers: VolunteerToCheck[]) => void

function Volunteer({ item, onChanged }: { item: VolunteerToCheck; onChanged: Update }) {
  const { t, tMaybe, language } = useI18n()
  const helps = item.status === 'active' || item.status === 'paused'
  return (
    <li className="space-y-4 py-5">
      <div>
        <h3 className="text-lg font-semibold">{item.name}</h3>
        <StatusText tone={item.status === 'pending' ? 'warning' : helps ? 'success' : 'neutral'}>{t(`operator.approval.${item.status}`)}</StatusText>
      </div>
      <Facts
        rows={[
          [t('operator.account'), t(`roles.${item.role}`)],
          [t('fields.email'), item.email],
          [t('fields.phone'), <PhoneLink key="phone" phone={item.contact_phone} />],
          [t('fields.city'), [item.city, ...item.areas].join(', ')],
          [t('volunteer.skills'), item.skills.map((skill) => tMaybe(`helpKind.${skill}`, skill)).join(', ')],
          [t('volunteer.about'), item.about],
          [t('waiting.sent'), formatDate(item.created_at, language)],
          [t('operator.answered'), item.decided_at && formatDate(item.decided_at, language)],
          [t('operator.reasonGiven'), item.decision_reason],
          [t('operator.endedByWorkers'), item.ended_by_workers.length > 0 && item.ended_by_workers.join(' · ')],
        ]}
      />
      {item.status === 'pending' && (
        <Decide
          name={item.name}
          approveExplain={t('operator.approveVolunteer')}
          rejectExplain={t('operator.rejectVolunteer')}
          identity={t('operator.identityVolunteer')}
          send={async (decision) => onChanged(await api.decideVolunteer(item.id, decision))}
        />
      )}
      {helps && (
        <WithReason danger label={t('operator.stopVolunteer')} explain={t('operator.stopVolunteerExplain')} send={async (reason) => onChanged(await api.stopVolunteer(item.id, reason))} />
      )}
    </li>
  )
}

/** People who want to help workers with papers. They meet workers, so somebody speaks to them first. */
export function VolunteersPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(api.volunteersToCheck)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const waiting = data.filter((item) => item.status === 'pending')
  const others = data.filter((item) => item.status !== 'pending')
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('operator.volunteers')} subtitle={t('operator.volunteersHint')} />
      <Section title={t('operator.status.pending')}>
        {waiting.length === 0 ? (
          <EmptyState title={t('operator.nobodyWaits')} />
        ) : (
          <RowList>
            {waiting.map((item) => (
              <Volunteer key={item.id} item={item} onChanged={setData} />
            ))}
          </RowList>
        )}
      </Section>
      {others.length > 0 && (
        <Section title={t('operator.answeredBefore')}>
          <RowList>
            {others.map((item) => (
              <Volunteer key={item.id} item={item} onChanged={setData} />
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
