import { useState } from 'react'
import { AgreeToTerms } from '@/legal/AgreeToTerms'

/** The tick box together with its check: `agreed()` is false and shows a hint until the box is ticked. */
export function useAgreement() {
  const [checked, setChecked] = useState(false)
  const [missing, setMissing] = useState(false)
  return {
    agreed: () => {
      setMissing(!checked)
      return checked
    },
    box: <AgreeToTerms checked={checked} onChange={setChecked} missing={missing} />,
  }
}
