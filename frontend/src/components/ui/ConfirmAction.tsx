import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'

interface ConfirmActionProps {
  /** On the button, before and after asking. */
  label: string
  /** What will happen, in one sentence. */
  explain?: string
  action: () => Promise<unknown>
  onDone: () => void
  /** The words of the button start where the text above starts. */
  flush?: boolean
}

/** A button that asks once more before it does something that cannot be undone. */
export function ConfirmAction({ label, explain, action, onDone, flush }: ConfirmActionProps) {
  const { t } = useI18n()
  const [asking, setAsking] = useState(false)
  const { busy, error, run } = useSubmit()
  const confirm = async () => {
    if (await run(async () => (await action(), true))) {
      setAsking(false)
      onDone()
    }
  }
  if (!asking) {
    return (
      <Button variant="ghost" className={flush ? '-ml-5 text-left' : undefined} onClick={() => setAsking(true)}>
        {label}
      </Button>
    )
  }
  return (
    <div role="group" aria-label={label} className="w-full space-y-3 rounded-lg border border-terracotta-500 bg-white p-4">
      {explain && <p>{explain}</p>}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button variant="danger" onClick={() => void confirm()} loading={busy}>
          {label}
        </Button>
        <Button variant="secondary" onClick={() => setAsking(false)} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  )
}
