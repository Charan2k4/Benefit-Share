import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { LONG_LIST } from '@/utils/search'

interface ListSearchProps {
  label: string
  value: string
  onChange: (value: string) => void
  /** Entries in the whole list, and how many of them fit what was typed. */
  total: number
  found: number
}

/** A search field for a list on the same page. Short lists do not get one. */
export function ListSearch({ label, value, onChange, total, found }: ListSearchProps) {
  const { t } = useI18n()
  if (total <= LONG_LIST && !value) return null
  return (
    <div role="search" className="space-y-2">
      <TextField type="search" enterKeyHint="search" autoComplete="off" label={label} value={value} onChange={(event) => onChange(event.target.value)} />
      <p role="status" className="text-muted">
        {value.trim() && (found === 0 ? t('list.noneFound') : t('list.found', { count: found }))}
      </p>
    </div>
  )
}
