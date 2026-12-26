import { useState, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { ConfirmCheckbox } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import { ApiError } from '@/services/apiClient'
import type { AccountClosing } from '@/types/api'
import { formatDate, formatMoney, isPositive } from '@/utils/money'
import { profilePath } from '@/utils/roles'

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Block>
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-1 space-y-1">{children}</div>
    </Block>
  )
}

/** The account closes on a date. Until then one tap keeps it. */
function Pending({ closing, onChanged }: { closing: AccountClosing; onChanged: () => void }) {
  const { t, tError, language } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const keep = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.keepAccount()
      onChanged()
    } catch (problem) {
      setError(tError(problem))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-5">
      <Alert tone="warning" title={t('closing.pendingTitle', { date: formatDate(closing.scheduled_for, language) })}>
        <p>{t('closing.pendingBody', { date: formatDate(closing.requested_at, language) })}</p>
        {closing.delayed && <p>{t('closing.delayed')}</p>}
      </Alert>
      {error && <Alert tone="error">{error}</Alert>}
      <Button size="lg" onClick={() => void keep()} loading={busy}>
        {t('closing.keep')}
      </Button>
    </div>
  )
}

function AskToClose({ closing, onChanged }: { closing: AccountClosing; onChanged: () => void }) {
  const { t, tError, language } = useI18n()
  const { signOut } = useAuth()
  const [understood, setUnderstood] = useState(false)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loginAgain, setLoginAgain] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const open = closing.active_jobs > 0 || closing.running_placements > 0 || isPositive(closing.money_open)

  const close = async () => {
    setMissing(!understood)
    if (!understood) return
    setBusy(true)
    setError(null)
    try {
      await api.closeAccount()
      onChanged()
    } catch (problem) {
      // The server accepts this only shortly after a login: a phone left on a table must not be enough.
      if (problem instanceof ApiError && problem.code === 'login_again') setLoginAgain(true)
      else setError(tError(problem))
    } finally {
      setBusy(false)
    }
  }

  if (closing.blocked) return <Alert tone="warning">{t('closing.lastAdministrator')}</Alert>
  if (loginAgain) {
    return (
      <div className="space-y-5">
        <Alert title={t('closing.loginAgainTitle')}>{t('closing.loginAgain')}</Alert>
        {/* Without a notice the login page sends the person back to this page. */}
        <Button size="lg" onClick={() => void signOut(null)}>
          {t('closing.loginAgainButton')}
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-6">
      <Part title={t('closing.deleted')}>
        <p>{t('closing.deletedBody')}</p>
      </Part>
      <Part title={t('closing.kept')}>
        <p>{t('closing.keptBody')}</p>
      </Part>
      <Part title={t('closing.when')}>
        <p>{t('closing.whenBody')}</p>
      </Part>
      {open && (
        <Alert tone="warning" title={t('closing.now')}>
          {closing.active_jobs > 0 && <p>{t('closing.jobs', { count: closing.active_jobs })}</p>}
          {closing.running_placements > 0 && <p>{t('closing.placements', { count: closing.running_placements })}</p>}
          {isPositive(closing.money_open) && <p>{t('closing.money', { amount: formatMoney(closing.money_open, language) })}</p>}
          <p>{t('closing.download')}</p>
        </Alert>
      )}
      <ConfirmCheckbox checked={understood} onChange={setUnderstood} label={t('closing.understood')} error={missing && !understood ? t('employment.confirmRequired') : null} />
      {error && <Alert tone="error">{error}</Alert>}
      <Button variant="danger" size="lg" onClick={() => void close()} loading={busy}>
        {t('closing.button')}
      </Button>
    </div>
  )
}

export function CloseAccountPage() {
  const { t } = useI18n()
  const { role, refreshProfile } = useAuth()
  const { data, error, reload } = useAsync(api.accountClosing)
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Spinner />
  const changed = () => {
    reload()
    void refreshProfile() // the line above every page
  }
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('closing.title')} backTo={role ? profilePath(role) : undefined} />
      {data.status === 'pending' ? <Pending closing={data} onChanged={changed} /> : <AskToClose closing={data} onChanged={changed} />}
    </div>
  )
}
