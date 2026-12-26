import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Block, SectionHeader } from '@/components/ui/Section'
import { Switch } from '@/components/ui/Switch'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { WorkerDetails } from '@/types/api'

/** The worker decides who sees the work area and who may send invitations. Saved with each tap. */
export function PrivacyCard({ worker }: { worker: WorkerDetails }) {
  const { t } = useI18n()
  const [current, setCurrent] = useState(worker)
  const { busy, error, run } = useSubmit()
  const save = async (change: Partial<Pick<WorkerDetails, 'share_location' | 'allow_invitations'>>) => {
    const saved = await run(() => api.updateWorkerProfile(change))
    if (saved) setCurrent(saved)
  }
  return (
    <Block>
      <SectionHeader title={t('privacy.title')} description={t('privacy.hint')} />
      <Switch label={t('privacy.shareLocation')} hint={t('privacy.shareLocationHint')} checked={current.share_location} disabled={busy} onChange={(on) => void save({ share_location: on })} />
      <Switch label={t('privacy.allowInvitations')} hint={t('privacy.allowInvitationsHint')} checked={current.allow_invitations} disabled={busy} onChange={(on) => void save({ allow_invitations: on })} />
      {error && <Alert tone="error" className="mt-3">{error}</Alert>}
    </Block>
  )
}
