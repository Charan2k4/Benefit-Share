import { useState, type FormEvent, type ReactNode } from 'react'
import { ListSearch } from '@/components/ListSearch'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, Section } from '@/components/ui/Section'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { HomePlaceInput } from '@/services/societyApi'
import { Buildings } from '@/society/Buildings'
import { PlaceFields } from '@/society/PlaceFields'
import type { Building, SocietyHome } from '@/types/api'
import { cleanHouseholdCode } from '@/utils/householdCode'
import { formatDate } from '@/utils/money'
import { isHouseholdCode } from '@/utils/remember'
import { matches } from '@/utils/search'
import { blankToNull } from '@/utils/validation'

const NOWHERE: HomePlaceInput = { building_id: null, unit: null }
const tidy = (place: HomePlaceInput): HomePlaceInput => ({ ...place, unit: blankToNull(place.unit ?? '') })

function HomeRow({ home, children }: { home: SocietyHome; children?: ReactNode }) {
  const { t, language } = useI18n()
  const place = [home.building, home.unit].filter(Boolean).join(', ')
  const closed = home.status === 'declined' || home.status === 'ended'
  const date = formatDate(home.closed_at ?? home.confirmed_at ?? home.asked_at, language)
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{home.name}</p>
        {place && <p className="font-medium">{place}</p>}
        {home.contact !== home.name && <p className="text-sm text-muted">{t('homes.contact', { name: home.contact })}</p>}
        <StatusText tone={home.status === 'confirmed' ? 'success' : closed ? 'neutral' : 'warning'}>{t(`homes.status.${home.status}`, { date })}</StatusText>
        {home.active_workers !== null && <p className="text-sm text-muted">{t('homes.workers', { count: home.active_workers })}</p>}
      </div>
      {children}
    </li>
  )
}

/** A household chose this society in its profile. */
function Asking({ home, buildings, onChanged }: { home: SocietyHome; buildings: Building[]; onChanged: () => void }) {
  const { t } = useI18n()
  const [place, setPlace] = useState<HomePlaceInput>({ building_id: home.building_id, unit: home.unit })
  const { busy, error, run } = useSubmit()
  const answer = async (accept: boolean) => {
    if (await run(() => api.answerHome(home.id, { accept, ...tidy(place) }))) onChanged()
  }
  return (
    <HomeRow home={home}>
      <PlaceFields buildings={buildings} value={place} onChange={setPlace} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void answer(true)} loading={busy}>
          {t('homes.accept')}
        </Button>
        <Button variant="secondary" onClick={() => void answer(false)} disabled={busy}>
          {t('homes.decline')}
        </Button>
      </div>
    </HomeRow>
  )
}

function OpenHome({ home, buildings, onChanged }: { home: SocietyHome; buildings: Building[]; onChanged: () => void }) {
  const { t } = useI18n()
  const [place, setPlace] = useState<HomePlaceInput | null>(null)
  const { busy, error, run } = useSubmit()
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!place || !(await run(() => api.changeHomePlace(home.id, tidy(place))))) return
    setPlace(null)
    onChanged()
  }
  const confirmed = home.status === 'confirmed'
  return (
    <HomeRow home={home}>
      {place ? (
        <form onSubmit={save} noValidate className="space-y-4 rounded-lg bg-sand-50 p-4">
          <PlaceFields buildings={buildings} value={place} onChange={setPlace} />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={busy}>
              {t('common.save')}
            </Button>
            <Button variant="secondary" onClick={() => setPlace(null)} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col items-start">
          <Button variant="ghost" className="-ml-5 text-left" onClick={() => setPlace({ building_id: home.building_id, unit: home.unit })}>
            {t('homes.changePlace')}
          </Button>
          <ConfirmAction
            flush
            label={t(confirmed ? 'homes.remove' : 'homes.takeBack')}
            explain={confirmed ? t('homes.removeHint', { household: home.name }) : undefined}
            action={() => api.removeHome(home.id)}
            onDone={onChanged}
          />
        </div>
      )}
    </HomeRow>
  )
}

function AddHome({ buildings, onChanged }: { buildings: Building[]; onChanged: () => void }) {
  const { t } = useI18n()
  const [code, setCode] = useState('')
  const [place, setPlace] = useState(NOWHERE)
  const [wrongCode, setWrongCode] = useState(false)
  const [asked, setAsked] = useState(false)
  const { busy, error, run } = useSubmit()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setAsked(false)
    const cleaned = cleanHouseholdCode(code)
    setWrongCode(!isHouseholdCode(cleaned))
    if (!isHouseholdCode(cleaned) || !(await run(() => api.inviteHome({ code: cleaned, ...tidy(place) })))) return
    setCode('')
    setPlace(NOWHERE)
    setAsked(true)
    onChanged()
  }
  return (
    <Block>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextField
          label={t('work.code')}
          hint={t('agency.codeHint')}
          value={code}
          maxLength={12}
          autoCapitalize="characters"
          autoComplete="off"
          className="font-mono text-xl uppercase tracking-widest"
          onChange={(e) => setCode(e.target.value)}
          error={wrongCode ? t('work.codeInvalid') : undefined}
        />
        <PlaceFields buildings={buildings} value={place} onChange={setPlace} />
        {error && <Alert tone="error">{error}</Alert>}
        {asked && <Alert tone="success">{t('homes.asked')}</Alert>}
        <Button type="submit" loading={busy}>
          {t('homes.ask')}
        </Button>
      </form>
    </Block>
  )
}

const load = () => Promise.all([api.societyHomes(), api.buildings()])

/** The homes of the society. A home belongs to it only when both sides agree. */
export function SocietyHomesPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(load)
  const [search, setSearch] = useState('')
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [homes, buildings] = data
  const order = new Map(buildings.map((building, index) => [building.id, index]))
  const position = (home: SocietyHome) => (home.building_id ? (order.get(home.building_id) ?? 0) : buildings.length)
  // What waits for an answer is always shown.
  const asking = homes.filter((home) => home.status === 'waiting_society')
  const others = homes.filter((home) => home.status !== 'waiting_society')
  const found = others.filter((home) => matches(search, [home.name, home.contact, home.building, home.unit]))
  const having = (...statuses: SocietyHome['status'][]) => found.filter((home) => statuses.includes(home.status))
  const asked = having('waiting_household')
  const earlier = having('declined', 'ended')
  const confirmed = having('confirmed').sort((a, b) => position(a) - position(b) || (a.unit ?? '').localeCompare(b.unit ?? '', undefined, { numeric: true }))

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('nav.homes')} subtitle={t('society.homesHint')} />
      {asking.length > 0 && (
        <Section title={t('homes.asking')} description={t('homes.askingHint')}>
          <RowList>
            {asking.map((home) => (
              <Asking key={home.id} home={home} buildings={buildings} onChanged={reload} />
            ))}
          </RowList>
        </Section>
      )}

      <ListSearch label={t('homes.search')} value={search} onChange={setSearch} total={others.length} found={found.length} />

      <Section title={t('homes.list')}>
        {confirmed.length === 0 ? (
          !search && <EmptyState title={t('homes.none')} description={t('homes.noneHint')} />
        ) : (
          <RowList>
            {confirmed.map((home) => (
              <OpenHome key={home.id} home={home} buildings={buildings} onChanged={reload} />
            ))}
          </RowList>
        )}
      </Section>

      {asked.length > 0 && (
        <Section title={t('roster.waiting')}>
          <RowList>
            {asked.map((home) => (
              <OpenHome key={home.id} home={home} buildings={buildings} onChanged={reload} />
            ))}
          </RowList>
        </Section>
      )}

      <Section title={t('homes.add')} description={t('homes.addHint')}>
        <AddHome buildings={buildings} onChanged={reload} />
      </Section>

      <Buildings buildings={buildings} onChanged={reload} />

      {earlier.length > 0 && (
        <Disclosure title={t('homes.earlier')} open={search.trim() ? true : undefined}>
          <ul className="-my-4 divide-y divide-sand-200">
            {earlier.map((home) => (
              <HomeRow key={home.id} home={home} />
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
