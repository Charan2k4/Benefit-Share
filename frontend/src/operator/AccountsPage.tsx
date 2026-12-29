import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { SelectField, TextField } from '@/components/ui/Field'
import { RowLink } from '@/components/ui/RowLink'
import { RowList } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { PeopleFilter } from '@/services/operatorApi'
import type { ApprovalStatus, PersonRow } from '@/types/api'
import { formatDate } from '@/utils/money'
import { ROLE_AREA } from '@/utils/roles'

const ROLES = Object.keys(ROLE_AREA) as PersonRow['role'][]
const APPROVALS: readonly ApprovalStatus[] = ['pending', 'active', 'paused', 'rejected', 'stopped', 'revoked']

function Row({ person }: { person: PersonRow }) {
  const { t, language } = useI18n()
  return (
    <li>
      <RowLink to={`/operator/accounts/${person.id}`} title={person.full_name}>
        {[
          t(`roles.${person.role}`),
          person.account_status !== 'active' && t('operator.accountPaused'),
          person.approval && t(`operator.approval.${person.approval}`),
          t('operator.since', { date: formatDate(person.created_at, language) }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </RowLink>
    </li>
  )
}

function Found({ filter }: { filter: PeopleFilter }) {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(() => api.people(filter))
  const { busy, error: moreError, run } = useSubmit()
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  if (data.people.length === 0) return <EmptyState title={t('operator.nobodyFound')} description={t('operator.nobodyFoundHint')} />
  const more = async () => {
    const next = await run(() => api.people(filter, data.people.length))
    if (next) setData({ total: next.total, people: [...data.people, ...next.people] })
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t('operator.found', { count: data.total })}</p>
      <RowList>
        {data.people.map((person) => (
          <Row key={person.id} person={person} />
        ))}
      </RowList>
      {moreError && <Alert tone="error">{moreError}</Alert>}
      {data.people.length < data.total && (
        <Button variant="secondary" onClick={() => void more()} loading={busy}>
          {t('operator.moreAccounts')}
        </Button>
      )}
    </div>
  )
}

/** Look for an account. The choice stays in the address, so Back from an account returns to the same list. */
export function AccountsPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const filter: PeopleFilter = {
    search: params.get('search') ?? '',
    role: params.get('role') ?? '',
    status: params.get('status') ?? '',
    approval: params.get('approval') ?? '',
  }
  const [search, setSearch] = useState(filter.search)
  const change = (part: Partial<PeopleFilter>) => setParams(Object.fromEntries(Object.entries({ ...filter, ...part }).filter(([, value]) => value)), { replace: true })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    change({ search: search.trim() })
  }
  const everything = { value: '', label: t('operator.all') }
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('operator.accounts')} subtitle={t('operator.accountsHint')} />
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <TextField label={t('operator.search')} type="search" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <Button type="submit">{t('operator.searchButton')}</Button>
      </form>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label={t('operator.role')}
          value={filter.role}
          onChange={(event) => change({ role: event.target.value })}
          options={[everything, ...ROLES.map((value) => ({ value, label: t(`roles.${value}`) }))]}
        />
        <SelectField
          label={t('operator.accountStatus')}
          value={filter.status}
          onChange={(event) => change({ status: event.target.value })}
          options={[everything, { value: 'active', label: t('operator.accountActive') }, { value: 'suspended', label: t('operator.accountPaused') }]}
        />
        <SelectField
          label={t('operator.approvalStatus')}
          value={filter.approval}
          onChange={(event) => change({ approval: event.target.value })}
          options={[everything, ...APPROVALS.map((value) => ({ value, label: t(`operator.approval.${value}`) }))]}
        />
      </div>
      <Found key={params.toString()} filter={filter} />
    </div>
  )
}
