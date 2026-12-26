import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { PlacementRow } from '@/organisations/PlacementCard'
import { api } from '@/services/api'
import type { Placement } from '@/types/api'
import { formatPhone } from '@/utils/phone'

const RUNNING: Placement['status'][] = ['proposed', 'accepted', 'active', 'on_leave']

function AgencyWorker({ placement, onDone }: { placement: Placement; onDone: () => void }) {
  const { t } = useI18n()
  const [asking, setAsking] = useState(false)
  const [neededFrom, setNeededFrom] = useState('')
  const { busy, error, run } = useSubmit()
  const canAsk = placement.status === 'active' || placement.status === 'on_leave'

  const ask = async (reason: string | null) => {
    if (await run(() => api.askForReplacement(placement.id, { reason: reason ?? '', needed_from: neededFrom || null }))) onDone()
  }
  const cancel = async () => {
    if ((await run(async () => (await api.cancelReplacement(placement.id), true))) !== undefined) onDone()
  }

  return (
    <PlacementRow placement={placement} viewer="employer" title={placement.worker_name}>
      <p className="text-sm text-muted">{t('agencyWorker.contact', { agency: placement.agency_name, phone: formatPhone(placement.agency_phone) })}</p>
      {placement.open_replacement && (
        <>
          <p className="font-medium">{t('agencyWorker.asked')}</p>
          {error && <Alert tone="error">{error}</Alert>}
          <Button variant="secondary" onClick={() => void cancel()} loading={busy}>
            {t('agencyWorker.cancelRequest')}
          </Button>
        </>
      )}
      {canAsk && !placement.open_replacement && !asking && (
        <Button variant="secondary" onClick={() => setAsking(true)}>
          {t('agencyWorker.ask')}
        </Button>
      )}
      {asking && !placement.open_replacement && (
        <ReasonForm
          label={t('agencyWorker.reason')}
          explain={t('agencyWorker.askHint')}
          button={t('agencyWorker.send')}
          required
          busy={busy}
          error={error}
          onSubmit={(r) => void ask(r)}
          onCancel={() => setAsking(false)}
        >
          <TextField label={t('agencyWorker.neededFrom')} type="date" optional value={neededFrom} onChange={(e) => setNeededFrom(e.target.value)} />
        </ReasonForm>
      )}
    </PlacementRow>
  )
}

/** Employer: workers who come through a staffing agency, and asking for someone else. */
export function AgencyPlacements({ placements, onChange }: { placements: Placement[]; onChange: () => void }) {
  const { t } = useI18n()
  const running = placements.filter((p) => RUNNING.includes(p.status))
  if (running.length === 0) return null
  return (
    <Section title={t('agencyWorker.title')}>
      <RowList>
        {running.map((placement) => (
          <AgencyWorker key={placement.id} placement={placement} onDone={onChange} />
        ))}
      </RowList>
    </Section>
  )
}
