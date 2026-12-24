import { Alert } from '@/components/ui/Alert'
import { Switch } from '@/components/ui/Switch'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { PaperKind } from '@/types/api'

/** "I have this paper". Saved at once. Never asks for a copy or a number. */
export function PaperSwitch({ kind, label, have, onChanged }: { kind: PaperKind; label: string; have: boolean; onChanged: (have: boolean) => void }) {
  const { busy, error, run } = useSubmit()
  const change = async (on: boolean) => {
    if (await run(async () => (await (on ? api.savePaper(kind) : api.removePaper(kind)), true))) onChanged(on)
  }
  return (
    <>
      <Switch label={label} checked={have} disabled={busy} onChange={(on) => void change(on)} />
      {error && <Alert tone="error">{error}</Alert>}
    </>
  )
}
