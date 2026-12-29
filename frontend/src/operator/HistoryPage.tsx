import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { Log } from '@/operator/parts'
import { api } from '@/services/api'

const PAGE = 30

/** Everything the team decided, newest first. It cannot be changed. */
export function HistoryPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(() => api.operatorHistory())
  const [end, setEnd] = useState(false)
  const { busy, error: moreError, run } = useSubmit()
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const more = async () => {
    const older = await run(() => api.operatorHistory(data.length))
    if (!older) return
    setEnd(older.length < PAGE)
    setData([...data, ...older])
  }
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('operator.history')} subtitle={t('operator.historyHint')} />
      <Log entries={data} />
      {moreError && <Alert tone="error">{moreError}</Alert>}
      {!end && data.length >= PAGE && (
        <Button variant="secondary" onClick={() => void more()} loading={busy}>
          {t('history.older')}
        </Button>
      )}
    </div>
  )
}
