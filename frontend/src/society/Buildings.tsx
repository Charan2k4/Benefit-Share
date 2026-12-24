import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Building } from '@/types/api'

function NameForm({ initial = '', button, save, onCancel }: { initial?: string; button: string; save: (name: string) => Promise<unknown>; onCancel?: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(initial)
  const [missing, setMissing] = useState(false)
  const { busy, error, run } = useSubmit()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setMissing(!name.trim())
    if (name.trim() && (await run(() => save(name.trim())))) setName('')
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextField label={t('buildings.name')} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} error={missing ? t('validation.required') : undefined} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="secondary" loading={busy}>
          {button}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </form>
  )
}

function BuildingRow({ building, onChanged }: { building: Building; onChanged: () => void }) {
  const { t } = useI18n()
  const [renaming, setRenaming] = useState(false)
  const rename = async (name: string) => {
    await api.renameBuilding(building.id, name)
    setRenaming(false)
    onChanged()
    return true
  }
  return (
    <li className="space-y-1 py-3">
      <p className="font-semibold">{building.name}</p>
      <p className="text-sm text-muted">{t('buildings.homes', { count: building.homes })}</p>
      {renaming ? (
        <NameForm initial={building.name} button={t('common.save')} save={rename} onCancel={() => setRenaming(false)} />
      ) : (
        <div className="flex flex-wrap gap-x-4">
          <Button variant="ghost" className="-ml-5" onClick={() => setRenaming(true)}>
            {t('buildings.rename')}
          </Button>
          {building.homes === 0 && <ConfirmAction label={t('buildings.remove')} action={() => api.removeBuilding(building.id)} onDone={onChanged} />}
        </div>
      )}
    </li>
  )
}

/** Towers or blocks. A society with single houses does not need them. */
export function Buildings({ buildings, onChanged }: { buildings: Building[]; onChanged: () => void }) {
  const { t } = useI18n()
  const add = async (name: string) => {
    await api.addBuilding(name)
    onChanged()
    return true
  }
  return (
    <Disclosure title={t('buildings.title')} summary={buildings.length > 0 ? buildings.map((b) => b.name).join(', ') : t('buildings.hint')}>
      <div className="space-y-5">
        {buildings.length > 0 && (
          <ul className="-mt-3 divide-y divide-sand-200">
            {buildings.map((building) => (
              <BuildingRow key={building.id} building={building} onChanged={onChanged} />
            ))}
          </ul>
        )}
        <NameForm button={t('buildings.add')} save={add} />
      </div>
    </Disclosure>
  )
}
