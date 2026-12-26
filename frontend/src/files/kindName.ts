import { useI18n } from '@/contexts/I18nContext'
import type { FileKind } from '@/types/api'

/** The name of a kind of paper, in the language of the app. */
export function useKindName() {
  const { t } = useI18n()
  return (kind: FileKind) => (kind === 'other' ? t('files.kind.other') : t(`papers.${kind}`))
}
