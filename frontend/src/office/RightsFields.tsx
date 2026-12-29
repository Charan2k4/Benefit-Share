import { ManyChoices } from '@/components/ui/Choices'
import { useI18n } from '@/contexts/I18nContext'
import { HELPER_RIGHTS } from '@/office/rights'
import type { HelperRights } from '@/types/api'

export function RightsFields({ value, onChange }: { value: HelperRights; onChange: (rights: HelperRights) => void }) {
  const { t } = useI18n()
  return (
    <ManyChoices
      label={t('helpers.rights')}
      hint={t('helpers.rightsHint')}
      options={HELPER_RIGHTS.map((right) => ({ value: right, label: t(`helpers.right.${right}`) }))}
      value={HELPER_RIGHTS.filter((right) => value[right])}
      onChange={(chosen) => onChange({ homes: chosen.includes('homes'), workers: chosen.includes('workers'), report: chosen.includes('report') })}
    />
  )
}
