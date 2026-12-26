import { Link2 } from 'lucide-react'
import { useState } from 'react'
import { QrCode } from '@/components/QrCode'
import { CopyButton, WhatsAppLink } from '@/components/ShareButtons'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, SectionHeader } from '@/components/ui/Section'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmployerDetails } from '@/types/api'
import { householdLink } from '@/utils/householdCode'
import { formatDate } from '@/utils/money'

type CodeState = Pick<EmployerDetails, 'household_code' | 'household_code_works' | 'household_code_expires_at'>

/**
 * Three ways to invite a worker, all with the same Household Code: scan the QR
 * code, open the link from WhatsApp, or type the code. Each only leads to a
 * request that the household has to approve.
 */
export function HouseholdCodeCard({ employer, manage = false }: { employer: CodeState; manage?: boolean }) {
  const { t, language } = useI18n()
  const [state, setState] = useState<CodeState>(employer)
  const [confirming, setConfirming] = useState<'new' | 'stop' | null>(null)
  const { busy, error, run } = useSubmit()
  const code = state.household_code
  const link = householdLink(code)

  const change = async (action: () => Promise<EmployerDetails>) => {
    const updated = await run(action)
    if (updated) setState(updated)
    setConfirming(null)
  }

  if (!state.household_code_works) {
    return (
      <Block>
        <SectionHeader title={t('invite.title')} />
        <p>{t('invite.notWorking')}</p>
        {error && <Alert tone="error" className="mt-4">{error}</Alert>}
        <Button className="mt-4" onClick={() => void change(api.newHouseholdCode)} loading={busy}>
          {t('household.regenerate')}
        </Button>
      </Block>
    )
  }

  return (
    <Block>
      <SectionHeader title={t('invite.title')} description={t('invite.hint')} />
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
        <div className="space-y-2 sm:w-60">
          <QrCode text={link} label={t('invite.qrLabel')} />
          <p className="text-sm text-muted">{t('invite.scan')}</p>
        </div>
        <div className="min-w-0 flex-1 space-y-5">
          <div>
            <WhatsAppLink message={t('invite.message', { link, code })} label={t('invite.whatsapp')} />
            <p className="mt-1.5 text-sm text-muted">{t('invite.whatsappHint')}</p>
          </div>
          <div>
            <p className="font-semibold">{t('work.code')}</p>
            <p className="mt-1 inline-block rounded-lg bg-sand-100 px-4 py-2 font-mono text-2xl font-semibold tracking-[0.25em]" aria-live="polite">
              {code}
            </p>
            <p className="mt-1 text-sm text-muted">
              {state.household_code_expires_at ? t('invite.validUntil', { date: formatDate(state.household_code_expires_at, language) }) : t('invite.validAlways')}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <CopyButton text={code} label={t('household.copyCode')} />
            <CopyButton text={link} label={t('common.copyLink')} icon={<Link2 className="size-5" aria-hidden />} />
          </div>
        </div>
      </div>

      {manage && (
        <div className="mt-6 border-t border-sand-200 pt-4">
          {confirming ? (
            <div className="space-y-3 rounded-lg bg-sand-50 p-4">
              <p>{t(confirming === 'new' ? 'household.regenerateHint' : 'invite.stopHint')}</p>
              <div className="flex flex-wrap gap-3">
                <Button
                  variant={confirming === 'stop' ? 'danger' : 'primary'}
                  onClick={() => void change(confirming === 'new' ? api.newHouseholdCode : api.stopHouseholdCode)}
                  loading={busy}
                >
                  {t(confirming === 'new' ? 'household.regenerate' : 'invite.stop')}
                </Button>
                <Button variant="secondary" onClick={() => setConfirming(null)} disabled={busy}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <Button variant="ghost" onClick={() => setConfirming('new')}>
                {t('household.regenerate')}
              </Button>
              <Button variant="ghost" onClick={() => setConfirming('stop')}>
                {t('invite.stop')}
              </Button>
            </div>
          )}
          {error && <Alert tone="error" className="mt-3">{error}</Alert>}
        </div>
      )}
    </Block>
  )
}
