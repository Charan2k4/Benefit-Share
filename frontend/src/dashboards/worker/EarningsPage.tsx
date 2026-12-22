import { useI18n } from '@/contexts/I18nContext'
import { PageTitle } from '@/dashboards/PageStates'
import { ConsolidatedMonthView } from '@/employment/ConsolidatedMonthView'
import { api } from '@/services/api'

/** Worker: salary from all households for one month, with the formula spelled out. */
export function EarningsPage() {
  const { t } = useI18n()
  return (
    <div className="space-y-2">
      <PageTitle title={t('earnings.title')} subtitle={t('earnings.subtitle')} />
      <ConsolidatedMonthView
        load={api.workerEarnings}
        linkFor={(id) => `/worker/work/${id}`}
        rowsTitle={t('earnings.byHousehold')}
        emptyTitle={t('earnings.none')}
        emptyHint={t('earnings.noneHint')}
      />
    </div>
  )
}
