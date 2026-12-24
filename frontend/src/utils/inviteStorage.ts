/**
 * Carries a society-admin invitation token across the email-verification
 * round trip (the verification link opens a new tab). This is NOT a permission:
 * the backend validates the token, its expiry and the invited email.
 */
const KEY = 'benefitshare.invitation'

export const inviteStorage = {
  save: (token: string) => localStorage.setItem(KEY, token),
  read: () => localStorage.getItem(KEY),
  clear: () => localStorage.removeItem(KEY),
}
