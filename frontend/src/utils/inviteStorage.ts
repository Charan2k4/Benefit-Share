/**
 * Carries an invitation (administrator of a society, or office helper) across
 * the email-verification round trip, because that link opens a new tab. This is
 * NOT a permission: the backend checks the token, its expiry and the invited
 * email.
 */
const KEY = 'benefitshare.invitation'

export type InvitationKind = 'administrator' | 'office_helper'

export interface StoredInvitation {
  token: string
  kind: InvitationKind
}

export const inviteStorage = {
  save: (token: string, kind: InvitationKind) => localStorage.setItem(KEY, JSON.stringify({ token, kind })),
  read(): StoredInvitation | null {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<StoredInvitation> | null
      if (typeof stored?.token !== 'string') return null
      return { token: stored.token, kind: stored.kind === 'office_helper' ? 'office_helper' : 'administrator' }
    } catch {
      return null
    }
  },
  clear: () => localStorage.removeItem(KEY),
}
