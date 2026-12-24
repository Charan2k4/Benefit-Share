import { SelectField, TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import type { HomePlaceInput } from '@/services/societyApi'
import type { Building } from '@/types/api'

/** Building and flat. The building is asked only when the society has written down its buildings. */
export function PlaceFields({ buildings, value, onChange }: { buildings: Building[]; value: HomePlaceInput; onChange: (value: HomePlaceInput) => void }) {
  const { t } = useI18n()
  const options = [{ value: '', label: t('homes.noBuilding') }, ...buildings.map((b) => ({ value: b.id, label: b.name }))]
  return (
    <>
      {buildings.length > 0 && (
        <SelectField
          label={t('homes.building')}
          options={options}
          value={value.building_id ?? ''}
          onChange={(e) => onChange({ ...value, building_id: e.target.value || null })}
        />
      )}
      <TextField label={t('homes.unit')} optional maxLength={40} value={value.unit ?? ''} onChange={(e) => onChange({ ...value, unit: e.target.value })} />
    </>
  )
}
