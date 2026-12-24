import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import type { WorkerResponse } from '@/types/api'
import { blankToNull } from '@/utils/validation'

/** Worker: confirm a record, or say what is wrong with it. */
export function WorkerResponseControls({
  status,
  onRespond,
}: {
  status: WorkerResponse
  onRespond: (response: 'acknowledged' | 'disputed', note: string | null) => Promise<boolean>
}) {
  const { t } = useI18n()
  const [disputing, setDisputing] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<null | 'ack' | 'dispute'>(null)
  if (status !== 'pending' && !disputing) return null
  const respond = async (response: 'acknowledged' | 'disputed') => {
    setBusy(response === 'acknowledged' ? 'ack' : 'dispute')
    const ok = await onRespond(response, blankToNull(note))
    setBusy(null)
    if (ok) setDisputing(false)
  }
  if (disputing) {
    return (
      <div className="space-y-3 rounded-xl bg-sand-50 p-3">
        <TextField label={t('salary.disputeNote')} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void respond('disputed')} loading={busy === 'dispute'}>
            {t('salary.sendDispute')}
          </Button>
          <Button variant="secondary" onClick={() => setDisputing(false)} disabled={busy !== null}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => void respond('acknowledged')} loading={busy === 'ack'}>
        {t('salary.confirmRecord')}
      </Button>
      <Button variant="secondary" onClick={() => setDisputing(true)} disabled={busy !== null}>
        {t('salary.dispute')}
      </Button>
    </div>
  )
}
