/**
 * Where the phone app keeps the login: in the Keychain (iOS), or encrypted with
 * a key from the Android Keystore. A browser has nothing like it and keeps the
 * login in localStorage, as Supabase does by default.
 */
const storage = async () => {
  const { KeychainAccess, SecureStorage } = await import('@aparajita/capacitor-secure-storage')
  // Never in a backup that is restored on another phone.
  await SecureStorage.setDefaultKeychainAccess(KeychainAccess.whenUnlockedThisDeviceOnly)
  return SecureStorage
}

let opened: ReturnType<typeof storage> | null = null
const open = () => (opened ??= storage())

export const secureSession = {
  getItem: async (key: string) => (await open()).getItem(key),
  setItem: async (key: string, value: string) => (await open()).setItem(key, value),
  removeItem: async (key: string) => (await open()).removeItem(key),
}
