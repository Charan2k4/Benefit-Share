import { FileText, HandCoins, IdCard, Landmark, NotebookPen, PiggyBank, Wallet } from 'lucide-react'
import { ChoiceLink } from '@/components/ui/ChoiceLink'
import { useI18n } from '@/contexts/I18nContext'
import { PageTitle } from '@/dashboards/PageStates'

const icon = 'size-7'

/** Worker: everything beyond the daily work, in four choices. */
export function HelpPage() {
  const { t } = useI18n()
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('help.title')} subtitle={t('help.hint')} />
      <div>
        <ChoiceLink to="/worker/help/schemes" title={t('help.schemes')} hint={t('help.schemesHint')} icon={<Landmark className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/papers" title={t('help.papers')} hint={t('help.papersHint')} icon={<FileText className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/money" title={t('help.money')} hint={t('help.moneyHint')} icon={<Wallet className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/passport" title={t('help.passport')} hint={t('help.passportHint')} icon={<IdCard className={icon} aria-hidden />} />
      </div>
    </div>
  )
}

/** The part "Money": what comes in and goes out, savings, and asking for help. */
export function HelpMoneyPage() {
  const { t } = useI18n()
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('help.money')} subtitle={t('help.moneyPrivate')} backTo="/worker/help" />
      <div>
        <ChoiceLink to="/worker/help/plan" title={t('help.plan')} hint={t('help.planHint')} icon={<NotebookPen className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/savings" title={t('help.savings')} hint={t('help.savingsHint')} icon={<PiggyBank className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/money-help" title={t('help.moneyHelp')} hint={t('help.moneyHelpHint')} icon={<HandCoins className={icon} aria-hidden />} />
      </div>
    </div>
  )
}
