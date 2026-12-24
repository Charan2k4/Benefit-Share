import { useI18n } from '@/contexts/I18nContext'
import { PageTitle } from '@/dashboards/PageStates'
import { ConsolidatedMonthView } from '@/employment/ConsolidatedMonthView'
import { HourlyPay } from '@/employment/HourlyPay'
import { api } from '@/services/api'

/** Worker: money from all households for one month, household by household, and the pay for one hour. */
export function EarningsPage() {
  const { t } = useI18n()
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('earnings.title')} />
      <ConsolidatedMonthView
        load={api.workerEarnings}
        linkFor={(id) => `/worker/work/${id}`}
        viewer="worker"
        rowsTitle={t('earnings.byHousehold')}
        emptyTitle={t('earnings.none')}
        emptyHint={t('earnings.noneHint')}
      />
      <HourlyPay />
    </div>
  )
}
