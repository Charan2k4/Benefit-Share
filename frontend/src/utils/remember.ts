const VALID_MS = 24 * 60 * 60_000

/**
 * Keeps one small note in this browser for a day, while somebody logs in or
 * registers. It only decides which page opens next and gives no access.
 */
function remembered(key: string, isValid: (value: string) => boolean) {
  return {
    save(value: string, now = Date.now()) {
      localStorage.setItem(key, JSON.stringify({ value, at: now }))
    },
    read(now = Date.now()): string | null {
      try {
        const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as { value?: unknown; at?: unknown } | null
        if (typeof stored?.value !== 'string' || typeof stored.at !== 'number') return null
        return now - stored.at < VALID_MS && isValid(stored.value) ? stored.value : null
      } catch {
        return null
      }
    },
    clear() {
      localStorage.removeItem(key)
    },
  }
}

export const isHouseholdCode = (value: string) => /^[A-Z0-9]{8}$/.test(value)

/** The Household Code a worker scanned or tapped. The household still has to approve the request. */
export const invitedTo = remembered('benefitshare.householdCode', isHouseholdCode)

/** Somebody came from the page for volunteers. */
export const wantsToVolunteer = remembered('benefitshare.volunteer', (value) => value === 'yes')
