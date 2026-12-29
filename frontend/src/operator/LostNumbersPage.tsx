import { Alert } from '@/components/ui/Alert'
import { EmptyState } from '@/components/ui/EmptyState'
import { PhoneLink } from '@/components/ui/PhoneLink'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { Decide, Facts } from '@/operator/parts'
import { api } from '@/services/api'
import type { RecoveryToCheck } from '@/types/api'
import { formatDate } from '@/utils/money'
import { formatPhone } from '@/utils/phone'

function Recovery({ item, onChanged }: { item: RecoveryToCheck; onChanged: (items: RecoveryToCheck[]) => void }) {
  const { t, language } = useI18n()
  return (
    <li className="space-y-4 py-5">
      <h3 className="text-lg font-semibold">{item.full_name}</h3>
      <Facts
        rows={[
          [t('operator.oldNumber'), formatPhone(item.old_phone)],
          [t('operator.newNumber'), <PhoneLink key="phone" phone={item.new_phone} />],
          [t('operator.nameOnAccount'), item.account_name ?? t('operator.noOldAccount')],
          [t('operator.accountSince'), item.account_since && formatDate(item.account_since, language)],
          [t('operator.theyWrote'), item.details],
          [t('waiting.sent'), formatDate(item.created_at, language)],
          [t('operator.whoKnows'), item.ask.length > 0 && item.ask.map((person) => [person.name, person.contact].filter(Boolean).join(': ')).join(' · ')],
        ]}
      />
      <Alert title={t('operator.howToCheck')}>
        <ol className="list-decimal space-y-1 pl-5">
          <li>{t('operator.check1')}</li>
          <li>{t('operator.check2')}</li>
          <li>{t('operator.check3')}</li>
        </ol>
      </Alert>
      <Decide
        name={item.full_name}
        approveExplain={t('operator.approveRecovery', { phone: formatPhone(item.new_phone) })}
        rejectExplain={t('operator.rejectRecovery')}
        identity={t('operator.identityRecovery')}
        canApprove={item.account_name !== null}
        send={async (decision) => onChanged(await api.decideRecovery(item.id, decision))}
      />
    </li>
  )
}

const load = () => Promise.all([api.recoveriesToCheck(), api.deletionsToWatch()])

/** Workers with a new number who want their old account, and accounts that wait to be closed. */
export function LostNumbersPage() {
  const { t, language } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(load)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [recoveries, deletions] = data
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('operator.lostNumbersTitle')} subtitle={t('operator.lostNumbersHint')} />
      <Section title={t('operator.lostNumbers')}>
        {recoveries.length === 0 ? (
          <EmptyState title={t('operator.nobodyWaits')} />
        ) : (
          <RowList>
            {recoveries.map((item) => (
              <Recovery key={item.id} item={item} onChanged={(items) => setData([items, deletions])} />
            ))}
          </RowList>
        )}
      </Section>
      <Section title={t('operator.closing')} description={t('operator.closingHint')}>
        {deletions.length === 0 ? (
          <p className="text-muted">{t('operator.noClosing')}</p>
        ) : (
          <RowList>
            {deletions.map((item) => (
              <li key={item.user_id} className="py-3">
                <p>{t('operator.closesOn', { asked: formatDate(item.asked_at, language), date: formatDate(item.scheduled_for, language) })}</p>
                {item.problem && <StatusText tone="warning">{item.problem}</StatusText>}
                <TextLink to={`/operator/accounts/${item.user_id}`}>{t('operator.openAccount')}</TextLink>
              </li>
            ))}
          </RowList>
        )}
      </Section>
    </div>
  )
}
