import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import {
  fetchMe,
  signIn as signInRequest,
  signOut as signOutRequest,
  signUp as signUpRequest,
} from '../api/auth'
import type { AuthUser } from '../api/auth'
import { clearOfflineData, readCachedUser, saveCachedUser } from '../api/offlineCache'
import { AuthContext } from './context'
import type { AuthContextValue, AuthStatus } from './context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [user, setUser] = useState<AuthUser | null>(null)

  useEffect(() => {
    let live = true

    fetchMe()
      .then((found) => {
        if (!live) return
        if (found) {
          saveCachedUser(found)
        } else {
          clearOfflineData()
        }
        setUser(found)
        setStatus(found ? 'authenticated' : 'anonymous')
      })
      .catch(() => {
        if (!live) return
        // An unreachable server is not the same as a signed-out user. Restoring
        // the last known user lets an offline reload reach the saved plan; every
        // write still needs the server, so nothing is silently accepted.
        const cached = readCachedUser()
        if (cached) {
          setUser(cached)
          setStatus('authenticated')
          return
        }
        setStatus('anonymous')
      })

    return () => {
      live = false
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await signInRequest({ email, password })
    saveCachedUser(result.user)
    setUser(result.user)
    setStatus('authenticated')
    return result.user
  }, [])

  const signUp = useCallback(async (displayName: string, email: string, password: string) => {
    const result = await signUpRequest({ displayName, email, password })
    saveCachedUser(result.user)
    setUser(result.user)
    setStatus('authenticated')
    return result.user
  }, [])

  const signOut = useCallback(async () => {
    try {
      await signOutRequest()
    } finally {
      clearOfflineData()
      setUser(null)
      setStatus('anonymous')
    }
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, signIn, signUp, signOut }),
    [status, user, signIn, signUp, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
