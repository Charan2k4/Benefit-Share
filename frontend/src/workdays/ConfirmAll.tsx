import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Attendance } from '@/types/api'

/** The server confirms at most 100 records at once. */
const AT_ONCE = 100

/** Confirms exactly the records on the screen, with the times they show. */
export function ConfirmAll({ records, onConfirmed }: { records: Attendance[]; onConfirmed: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  if (records.length < 2) return null
  const shown = records.slice(0, AT_ONCE)
  const confirm = async () => {
    // Also after a refusal: the worker may have changed a time, so load the new ones.
    await run(() => api.confirmWorkDays(shown))
    onConfirmed()
  }
  return (
    <div className="space-y-3">
      {error && <Alert tone="error">{error}</Alert>}
      <Button size="lg" onClick={() => void confirm()} loading={busy} className="w-full sm:w-auto">
        {t('record.confirmAll', { count: shown.length })}
      </Button>
    </div>
  )
}
