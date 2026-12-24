import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'

/** Bottom of every Profile page. */
export function LogoutButton() {
  const { signOut } = useAuth()
  const { t } = useI18n()
  return (
    <Button variant="secondary" className="w-full" onClick={() => void signOut()} icon={<LogOut className="size-5" aria-hidden />}>
      {t('nav.logout')}
    </Button>
  )
}
