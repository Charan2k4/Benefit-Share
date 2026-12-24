import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import type { HistoryEntry } from '@/types/api'
import { formatDateTime } from '@/utils/money'

const PAGE = 50

type Load = (offset?: number) => Promise<HistoryEntry[]>

function Entries({ load }: { load: Load }) {
  const { t, tMaybe, language } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(() => load())
  const [end, setEnd] = useState(false)
  const { busy, error: moreError, run } = useSubmit()
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const more = async () => {
    const older = await run(() => load(data.length))
    if (!older) return
    setEnd(older.length < PAGE)
    setData([...data, ...older])
  }
  return (
    <div className="space-y-4">
      {data.length === 0 && <p className="text-muted">{t('history.none')}</p>}
      <ul className="divide-y divide-sand-200">
        {data.map((entry) => (
          <li key={entry.id} className="py-3">
            <p>{tMaybe(`history.${entry.action}`, entry.action.replaceAll('_', ' '), Object.fromEntries(Object.entries(entry.details).map(([k, v]) => [k, v ?? ''])))}</p>
            <p className="text-sm text-muted">{formatDateTime(entry.created_at, language)}</p>
          </li>
        ))}
      </ul>
      {moreError && <Alert tone="error">{moreError}</Alert>}
      {!end && data.length >= PAGE && (
        <Button variant="secondary" onClick={() => void more()} loading={busy}>
          {t('history.older')}
        </Button>
      )}
    </div>
  )
}

/** Everything that happened on the lists of an agency or a society. Loaded when it is opened. */
export function History({ load }: { load: Load }) {
  const { t } = useI18n()
  const [opened, setOpened] = useState(false)
  return (
    <Disclosure title={t('history.title')} summary={t('history.hint')} onOpen={() => setOpened(true)}>
      {opened && <Entries load={load} />}
    </Disclosure>
  )
}
