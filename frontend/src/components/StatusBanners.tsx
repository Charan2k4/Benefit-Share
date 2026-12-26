import { WifiOff } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { connection, useConnection } from '@/services/connection'
import { env } from '@/utils/env'
import { formatDate, localeFor } from '@/utils/money'
import { closeAccountPath } from '@/utils/roles'

const strip = 'mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 px-4 text-sm font-medium sm:px-6'
const action = 'inline-flex min-h-12 items-center font-semibold underline underline-offset-4'

function Strip({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <div role="status" className={`${tone} print:hidden`}>
      <div className={strip}>{children}</div>
    </div>
  )
}

/** One calm line while the server is away. It goes by itself as soon as the server answers again. */
export function ConnectionBanner() {
  const { t, language } = useI18n()
  const { reachable, loadedAt } = useConnection()
  const [checking, setChecking] = useState(false)
  const [tried, setTried] = useState(false)
  if (reachable) return null
  const check = async () => {
    setChecking(true)
    setTried(!(await connection.check()))
    setChecking(false)
  }
  const time = loadedAt && new Date(loadedAt).toLocaleTimeString(localeFor(language), { hour: 'numeric', minute: '2-digit' })
  return (
    <Strip tone="bg-terracotta-100 text-terracotta-800">
      <WifiOff className="size-5 shrink-0" aria-hidden />
      <p className="py-2">
        {t(tried ? 'connection.still' : 'connection.lost')} {time && t('connection.old', { time })}
      </p>
      <button type="button" onClick={() => void check()} disabled={checking} className={action}>
        {t('common.tryAgain')}
      </button>
    </Strip>
  )
}

/** Above every page of the demo website. */
export function DemoBanner() {
  const { t } = useI18n()
  const { signOut } = useAuth()
  if (!env.demoMode) return null
  return (
    <Strip tone="bg-brand-700 text-white">
      <p className="py-2">{t('demo.banner')}</p>
      <button type="button" onClick={() => void signOut(null)} className={action}>
        {t('demo.other')}
      </button>
    </Strip>
  )
}

/** The account closes in a few days. The person can still keep it. */
export function ClosingBanner() {
  const { t, language } = useI18n()
  const { deletionOn, role } = useAuth()
  if (!deletionOn || !role) return null
  return (
    <Strip tone="bg-terracotta-100 text-terracotta-800">
      <p className="py-2">{t('closing.banner', { date: formatDate(deletionOn, language) })}</p>
      <Link to={closeAccountPath(role)} className={action}>
        {t('closing.keep')}
      </Link>
    </Strip>
  )
}
