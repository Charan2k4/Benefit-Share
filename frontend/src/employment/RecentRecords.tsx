import { ListChecks } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card, SectionHeader } from '@/components/ui/Card'
import { useI18n } from '@/contexts/I18nContext'
import { Amount, ResponseBadge } from '@/employment/ui'
import type { RecentRecord } from '@/types/api'
import { formatDate } from '@/utils/money'

/** Latest salary records across all employments, newest first. */
export function RecentRecords({ records, linkFor }: { records: RecentRecord[]; linkFor: (employmentId: string) => string }) {
  const { t, language } = useI18n()
  return (
    <Card>
      <SectionHeader title={t('worker.recent')} icon={<ListChecks className="size-5" aria-hidden />} />
      {records.length === 0 ? (
        <p className="text-muted">{t('salary.noRecords')}</p>
      ) : (
        <ul className="divide-y divide-sand-200">
          {records.map(({ employment_id, counterpart_name, transaction }) => (
            <li key={transaction.id}>
              <Link to={linkFor(employment_id)} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-sand-50">
                <div>
                  <p className="font-semibold">
                    {t(`txn.${transaction.transaction_type}`)} · <Amount value={transaction.amount} />
                  </p>
                  <p className="text-sm text-muted">
                    {counterpart_name} · {formatDate(transaction.transaction_date, language)}
                  </p>
                </div>
                <ResponseBadge status={transaction.worker_status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
