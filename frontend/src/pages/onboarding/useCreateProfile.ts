import { useAuth } from '@/contexts/AuthContext'
import { useSubmit } from '@/hooks/useSubmit'
import { ApiError } from '@/services/apiClient'
import type { Profile } from '@/types/api'

/** Creates the profile. The route guard then opens Home for the new account. */
export function useCreateProfile() {
  const { setProfile, refreshProfile } = useAuth()
  const { busy, error, run } = useSubmit()
  const create = (action: () => Promise<Profile>) =>
    run(async () => {
      try {
        setProfile(await action())
      } catch (problem) {
        // Finished on another phone in the meantime: just open that account.
        if (problem instanceof ApiError && problem.code === 'profile_exists') return refreshProfile()
        throw problem
      }
    })
  return { busy, error, create }
}
