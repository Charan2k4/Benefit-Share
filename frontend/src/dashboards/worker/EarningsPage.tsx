import { useI18n } from '@/contexts/I18nContext'
import { PageTitle } from '@/dashboards/PageStates'
import { ConsolidatedMonthView } from '@/employment/ConsolidatedMonthView'
import { RowLink } from '@/components/ui/RowLink'
import { RowList } from '@/components/ui/Section'
import { api } from '@/services/api'

/** Worker: money from all households for one month, household by household. */
export function EarningsPage() {
  const { t } = useI18n()
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('earnings.title')} subtitle={t('earnings.hint')} />
      <ConsolidatedMonthView
        load={api.workerEarnings}
        linkFor={(id) => `/worker/work/${id}`}
        viewer="worker"
        rowsTitle={t('earnings.byHousehold')}
        emptyTitle={t('earnings.none')}
        emptyHint={t('earnings.noneHint')}
      />
      <RowList>
        <li>
          <RowLink to="/worker/pay-per-hour" title={t('hourly.title')}>
            {t('hourly.link')}
          </RowLink>
        </li>
        <li>
          <RowLink to="/worker/help/plan" title={t('help.plan')}>
            {t('help.planHint')}
          </RowLink>
        </li>
      </RowList>
    </div>
  )
}
