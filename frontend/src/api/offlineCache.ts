/** Small, validated caches that let a reload work offline.
 *
 * The server remains the only authority. These values exist so the shell can
 * reach the last read-only plan instead of bouncing an offline user to the
 * login screen. They are cleared on sign-out and account deletion.
 */

import type { AuthUser } from './auth'
import type { OnboardingData } from './onboarding'
import { clearPlanCache } from './planCache'
import type { StopState } from './stop'

const USER_KEY = 'cadence.user.v1'
const ONBOARDING_KEY = 'cadence.onboarding.v1'
const STOP_KEY = 'cadence.stop.v1'

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function read<T>(key: string, valid: (value: unknown) => value is T): T | null {
  try {
    const raw = storage()?.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return valid(parsed) ? parsed : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    storage()?.setItem(key, JSON.stringify(value))
  } catch {
    // Caching is best-effort; the live request already succeeded.
  }
}

function isUser(value: unknown): value is AuthUser {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<AuthUser>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.email === 'string' &&
    typeof candidate.displayName === 'string'
  )
}

function isOnboarding(value: unknown): value is OnboardingData {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<OnboardingData>
  return (
    typeof candidate.completed === 'boolean' &&
    candidate.profile !== undefined &&
    candidate.rules !== undefined
  )
}

export function readCachedUser(): AuthUser | null {
  return read(USER_KEY, isUser)
}

export function saveCachedUser(user: AuthUser): void {
  write(USER_KEY, user)
}

function isStop(value: unknown): value is StopState {
  if (!value || typeof value !== 'object') return false
  return typeof (value as Partial<StopState>).active === 'boolean'
}

export function readCachedOnboarding(): OnboardingData | null {
  return read(ONBOARDING_KEY, isOnboarding)
}

export function saveCachedOnboarding(data: OnboardingData): void {
  write(ONBOARDING_KEY, data)
}

export function readCachedStop(): StopState | null {
  return read(STOP_KEY, isStop)
}

export function saveCachedStop(data: StopState): void {
  write(STOP_KEY, data)
}

export function clearOfflineData(): void {
  try {
    storage()?.removeItem(USER_KEY)
    storage()?.removeItem(ONBOARDING_KEY)
    storage()?.removeItem(STOP_KEY)
  } catch {
    // Nothing to clear.
  }
  clearPlanCache()
}
