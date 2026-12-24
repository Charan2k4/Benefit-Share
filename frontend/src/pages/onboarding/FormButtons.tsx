import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'

/** Submit button with an optional way back. */
export function FormButtons({ label, busy, onBack }: { label: string; busy: boolean; onBack?: () => void }) {
  const { t } = useI18n()
  return (
    <div className="space-y-3">
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {label}
      </Button>
      {onBack && (
        <Button variant="ghost" className="w-full" onClick={onBack} disabled={busy}>
          {t('common.back')}
        </Button>
      )}
    </div>
  )
}
