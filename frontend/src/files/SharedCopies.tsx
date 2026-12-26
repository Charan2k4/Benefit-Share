import { useKindName } from '@/files/kindName'
import { OpenCopy } from '@/files/OpenCopy'
import { useI18n } from '@/contexts/I18nContext'
import type { SharedFile } from '@/types/api'

/** For a volunteer or a household: the copies a worker lets them open. */
export function SharedCopies({ files }: { files: SharedFile[] }) {
  const { t } = useI18n()
  const nameOf = useKindName()
  if (files.length === 0) return null
  return (
    <div className="space-y-2">
      <p className="font-semibold">{t('files.received')}</p>
      <p className="text-sm text-muted">{t('files.receivedHint')}</p>
      <ul className="space-y-3">
        {files.map((file) => (
          <li key={file.id} className="space-y-1">
            <p>{nameOf(file.kind)}</p>
            <OpenCopy id={file.id} kind={file.kind} />
          </li>
        ))}
      </ul>
    </div>
  )
}
