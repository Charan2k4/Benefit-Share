import { FileText, HandCoins, Handshake, IdCard, Landmark, NotebookPen, PiggyBank } from 'lucide-react'
import { ChoiceLink } from '@/components/ui/ChoiceLink'
import { Section } from '@/components/ui/Card'
import { useI18n } from '@/contexts/I18nContext'
import { PageTitle } from '@/dashboards/PageStates'

const icon = 'size-7'

/** Worker: everything beyond the daily work, one tap away. */
export function HelpPage() {
  const { t } = useI18n()
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('help.title')} />
      <Section title={t('help.groupMine')}>
        <ChoiceLink to="/worker/help/schemes" title={t('help.schemes')} hint={t('help.schemesHint')} icon={<Landmark className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/papers" title={t('help.papers')} hint={t('help.papersHint')} icon={<FileText className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/money" title={t('help.plan')} hint={t('help.planHint')} icon={<NotebookPen className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/savings" title={t('help.savings')} hint={t('help.savingsHint')} icon={<PiggyBank className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/passport" title={t('help.passport')} hint={t('help.passportHint')} icon={<IdCard className={icon} aria-hidden />} />
      </Section>
      <Section title={t('help.groupAsk')}>
        <ChoiceLink to="/worker/help/money-help" title={t('help.moneyHelp')} hint={t('help.moneyHelpHint')} icon={<HandCoins className={icon} aria-hidden />} />
        <ChoiceLink to="/worker/help/paper-help" title={t('help.paperHelp')} hint={t('help.paperHelpHint')} icon={<Handshake className={icon} aria-hidden />} />
      </Section>
    </div>
  )
}
