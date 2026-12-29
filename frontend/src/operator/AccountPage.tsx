import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { PhoneLink } from '@/components/ui/PhoneLink'
import { Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { Facts, Log, WithReason } from '@/operator/parts'
import { api } from '@/services/api'
import { formatDate } from '@/utils/money'

const LIST = '/operator/accounts'

/** One account: who, which role, its state and its history. No wages, no requests for help, no papers. */
export function AccountPage() {
  const { t, language } = useI18n()
  const navigate = useNavigate()
  const { id = '' } = useParams()
  const { data, error, loading, reload, setData } = useAsync(() => api.person(id))
  const [resetDone, setResetDone] = useState(false)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const paused = data.account_status !== 'active'
  if (resetDone) {
    return (
      <div className="max-w-3xl space-y-6">
        <PageTitle title={t('operator.resetDone')} subtitle={t('operator.resetDoneHint', { name: data.full_name })} onBack={() => navigate(LIST)} />
      </div>
    )
  }
  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-4">
        <PageTitle title={data.full_name} subtitle={t('operator.accountHint')} backTo={LIST} />
        <StatusText tone={paused ? 'error' : 'success'}>{t(data.closed ? 'operator.accountClosed' : paused ? 'operator.accountPaused' : 'operator.accountActive')}</StatusText>
        <Facts
          rows={[
            [t('operator.role'), t(`roles.${data.role}`)],
            [t('operator.approvalStatus'), data.approval && t(`operator.approval.${data.approval}`)],
            [t('operator.organisation'), data.organisation],
            [t('fields.email'), data.email],
            [t('fields.phone'), data.phone && <PhoneLink key="phone" phone={data.phone} />],
            [t('operator.phoneCheck'), data.phone && t(data.phone_verified ? 'login.phoneVerified' : 'login.phoneNotVerified')],
            [t('operator.accountSince'), formatDate(data.created_at, language)],
            [t('operator.closing'), data.closes_on && formatDate(data.closes_on, language)],
          ]}
        />
      </div>

      {(data.can_suspend || data.can_reactivate) && (
        <Section title={t('operator.pauseTitle')} description={t('operator.pauseHint')}>
          {data.can_suspend && (
            <WithReason key="pause" danger label={t('operator.pause')} explain={t('operator.pauseExplain')} send={async (reason) => setData(await api.suspendPerson(id, reason))} />
          )}
          {data.can_reactivate && (
            <WithReason key="again" label={t('operator.reactivate')} explain={t('operator.reactivateExplain')} send={async (reason) => setData(await api.reactivatePerson(id, reason))} />
          )}
        </Section>
      )}

      {data.role !== 'operator' && !data.closed && (
        <Section title={t('operator.wrongRole')} description={t('operator.wrongRoleHint')}>
          {data.reset_problem === null ? (
            <WithReason
              danger
              label={t('operator.reset')}
              explain={t('operator.resetExplain')}
              send={async (reason) => {
                await api.resetSetup(id, reason)
                setResetDone(true)
              }}
            />
          ) : (
            <p>{t(data.reset_problem === 'role' ? 'operator.resetNotRole' : 'operator.resetNotRecords')}</p>
          )}
        </Section>
      )}

      <Section title={t('operator.history')}>
        <Log entries={data.history} />
      </Section>
    </div>
  )
}
