import { useEffect, useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'
import { useKindName } from '@/files/kindName'
import { useSubmit } from '@/hooks/useSubmit'
import { saveFile } from '@/phone/phoneApp'
import { openPaperCopy } from '@/services/paperFiles'
import type { FileKind } from '@/types/api'


/** Shows a photo on the page. A PDF is handed to the phone or the browser. Nothing is kept after leaving the page. */
export function OpenCopy({ id, kind }: { id: string; kind: FileKind }) {
  const { t } = useI18n()
  const nameOf = useKindName()
  const [photo, setPhoto] = useState<string | null>(null)
  const { busy, error, run } = useSubmit()
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo)), [photo])

  const open = async () => {
    const copy = await run(() => openPaperCopy(id))
    if (!copy) return
    if (copy.type.startsWith('image/')) setPhoto(URL.createObjectURL(copy))
    else await run(() => saveFile(copy, `${kind}.pdf`))
  }
  return (
    <div className="space-y-3">
      {error && <Alert tone="error">{error}</Alert>}
      {photo && <img src={photo} alt={nameOf(kind)} className="max-h-[80vh] w-full border border-sand-300 bg-white object-contain" />}
      <Button variant="secondary" onClick={() => (photo ? setPhoto(null) : void open())} loading={busy}>
        {t(photo ? 'files.close' : 'files.open')}
      </Button>
    </div>
  )
}
