import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { Amount, ResponseStatusText, type Viewer } from '@/employment/ui'
import { WorkerResponseControls } from '@/employment/WorkerResponseControls'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Contribution } from '@/types/api'
import { cn } from '@/utils/cn'
import { formatDate } from '@/utils/money'

function Row({ item, viewer, onChanged }: { item: Contribution; viewer: Viewer; onChanged: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [cancelling, setCancelling] = useState(false)
  const voided = item.voided_at !== null

  const respond = async (response: 'acknowledged' | 'disputed', note: string | null) => {
    const ok = (await run(() => api.checkContribution(item.id, { response, note }))) !== undefined
    if (ok) onChanged()
    return ok
  }
  const cancel = async (reason: string | null) => {
    if (await run(() => api.voidContribution(item.id, reason ?? ''))) onChanged()
  }
  return (
    <li className="space-y-2 py-3">
      <div className={cn(voided && 'opacity-60')}>
        <p className={cn('font-semibold', voided && 'line-through')}>
          <Amount value={item.amount} />
        </p>
        <p className="text-sm text-muted">
          {formatDate(item.given_on, language)} · {t(`method.${item.payment_method}`)}
        </p>
        {item.note && <p className="text-sm text-muted">{item.note}</p>}
      </div>
      {voided ? <StatusText>{t('txn.voidedReason', { reason: item.void_reason ?? '' })}</StatusText> : <ResponseStatusText status={item.worker_status} viewer={viewer} />}
      {item.worker_note && <p className="text-sm text-marigold-800">{t('salary.workerNote', { note: item.worker_note })}</p>}
      {error && !cancelling && <Alert tone="error">{error}</Alert>}
      {!voided && viewer === 'worker' && <WorkerResponseControls status={item.worker_status} onRespond={respond} />}
      {!voided && viewer === 'employer' && !cancelling && (
        <button type="button" onClick={() => setCancelling(true)} className="min-h-12 font-semibold text-red-700 underline-offset-4 hover:underline">
          {t('salary.void')}
        </button>
      )}
      {cancelling && (
        <ReasonForm
          label={t('salary.voidReason')}
          explain={t('salary.voidHint')}
          button={t('salary.void')}
          required
          danger
          busy={busy}
          error={error}
          onSubmit={(reason) => void cancel(reason)}
          onCancel={() => setCancelling(false)}
        />
      )}
    </li>
  )
}

/** Money that was given as help. The worker says whether it arrived; the household can cancel a wrong record. */
export function Contributions({ items, viewer, onChanged }: { items: Contribution[]; viewer: Viewer; onChanged: () => void }) {
  if (items.length === 0) return null
  return (
    <ul className="divide-y divide-sand-200 border-t border-sand-200">
      {items.map((item) => (
        <Row key={item.id} item={item} viewer={viewer} onChanged={onChanged} />
      ))}
    </ul>
  )
}
