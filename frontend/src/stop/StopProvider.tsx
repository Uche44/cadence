import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { readCachedStop, saveCachedStop } from '../api/offlineCache'
import { fetchStopState, restForToday, saveSymptomNote } from '../api/stop'
import type { StopState } from '../api/stop'
import { useAuth } from '../auth/context'
import { useOnboarding } from '../onboarding/context'
import { StopContext } from './context'
import type { StopContextValue, StopStatus } from './context'

/**
 * Today's stop state, loaded once and shared by the guard and the stop screen.
 *
 * The guard is what makes navigation honest: if a stop is active, every route
 * that could offer movement is redirected here, so a bookmark or a bottom-nav
 * tap cannot walk around the decision the user just made.
 */
export function StopProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, user } = useAuth()
  const { status: onboardingStatus, data: onboarding } = useOnboarding()
  const [status, setStatus] = useState<StopStatus>('idle')
  const [data, setData] = useState<StopState | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Whose stop state is in `data`. Without this, signing out and back in as
  // someone else could briefly show the previous person's day.
  const [ownerId, setOwnerId] = useState<string | null>(null)

  const userId = user?.id ?? null
  const completed = onboarding?.completed ?? false
  const eligible =
    authStatus === 'authenticated' && onboardingStatus === 'ready' && completed && userId !== null

  useEffect(() => {
    if (!eligible || userId === null) return

    let live = true
    const load = async () => {
      setStatus('loading')
      setError(null)
      try {
        const next = await fetchStopState()
        if (!live) return
        saveCachedStop(next)
        setData(next)
        setOwnerId(userId)
        setStatus('ready')
      } catch {
        if (!live) return
        const cached = readCachedStop()
        if (cached) {
          setData(cached)
          setOwnerId(userId)
          setStatus('ready')
          return
        }
        setOwnerId(userId)
        setStatus('error')
        setError('We could not check whether today is stopped. Please try again.')
      }
    }

    void load()

    return () => {
      live = false
    }
  }, [eligible, userId])

  const refresh = useCallback(async () => {
    if (!eligible || userId === null) return

    setStatus('loading')
    setError(null)
    try {
      const next = await fetchStopState()
      saveCachedStop(next)
      setData(next)
      setOwnerId(userId)
      setStatus('ready')
    } catch (caught) {
      setOwnerId(userId)
      setStatus('error')
      setError('We could not check whether today is stopped. Please try again.')
      throw caught
    }
  }, [eligible, userId])

  const rest = useCallback(async () => {
    const next = await restForToday()
    saveCachedStop(next)
    setData(next)
    setOwnerId(userId)
    setStatus('ready')
    setError(null)
    return next
  }, [userId])

  const addNote = useCallback(
    async (note: string) => {
      const next = await saveSymptomNote(note)
      saveCachedStop(next)
      setData(next)
      setOwnerId(userId)
      setStatus('ready')
      setError(null)
      return next
    },
    [userId],
  )

  // Only the current account's state is visible. Before the first load this is
  // `idle`, which the guard already renders as "Checking today…".
  const owns = userId !== null && ownerId === userId
  const effectiveStatus: StopStatus = eligible && owns ? status : 'idle'
  const effectiveData = eligible && owns ? data : null
  const effectiveError = eligible && owns ? error : null

  const value = useMemo<StopContextValue>(
    () => ({
      status: effectiveStatus,
      data: effectiveData,
      error: effectiveError,
      refresh,
      rest,
      addNote,
    }),
    [effectiveStatus, effectiveData, effectiveError, refresh, rest, addNote],
  )

  return <StopContext.Provider value={value}>{children}</StopContext.Provider>
}
