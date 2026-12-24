import { Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'
import { useInstall } from '@/phone/installable'

/** On every Profile page, when this phone or computer can install the app. */
export function InstallApp() {
  const { t } = useI18n()
  const { way, install } = useInstall()
  if (way === null) return null
  if (way === 'instructions') return <p>{t('install.iphone')}</p>
  return (
    <Button variant="secondary" className="w-full" onClick={() => void install()} icon={<Smartphone className="size-5" aria-hidden />}>
      {t('install.button')}
    </Button>
  )
}
