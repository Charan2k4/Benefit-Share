import { Copy, KeyRound, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'

/** The employer's household code: workers type it to send a connection request. */
export function ConnectionCodeCard({ code: initialCode, allowRegenerate = false }: { code: string; allowRegenerate?: boolean }) {
  const { t } = useI18n()
  const [code, setCode] = useState(initialCode)
  const [copied, setCopied] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const { busy, error, run } = useSubmit(t('errors.generic'))

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked: the code is on screen to read out.
    }
  }

  const regenerate = async () => {
    const updated = await run(api.regenerateConnectionCode)
    if (updated) setCode(updated.connection_code)
    setConfirming(false)
  }

  return (
    <Card>
      <SectionHeader title={t('requests.codeTitle')} description={t('requests.codeHint')} icon={<KeyRound className="size-5" aria-hidden />} />
      <div className="flex flex-wrap items-center gap-3">
        <p className="rounded-xl bg-sand-100 px-4 py-2 font-mono text-2xl font-bold tracking-[0.3em]" aria-live="polite">
          {code}
        </p>
        <Button variant="secondary" onClick={() => void copy()} icon={<Copy className="size-5" aria-hidden />}>
          {copied ? t('common.copied') : t('common.copyCode')}
        </Button>
      </div>
      {allowRegenerate && (
        <div className="mt-4 space-y-2">
          {confirming ? (
            <div className="space-y-3 rounded-xl bg-sand-50 p-3">
              <p className="text-sm">{t('household.regenerateHint')}</p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void regenerate()} loading={busy}>
                  {t('household.regenerate')}
                </Button>
                <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" onClick={() => setConfirming(true)} icon={<RefreshCw className="size-4" aria-hidden />}>
              {t('household.regenerate')}
            </Button>
          )}
          {error && <Alert tone="error">{error}</Alert>}
        </div>
      )}
    </Card>
  )
}
