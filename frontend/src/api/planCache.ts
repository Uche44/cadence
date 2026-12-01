/** The last plan read on this device, for an honest offline view.
 *
 * This is a saved copy, not a source of truth. The Plan screen labels it with
 * the time it was saved and disables every action until the network returns.
 */

import type { PlanData } from './plan'

const STORAGE_KEY = 'cadence.lastPlan.v1'

export interface CachedPlan {
  savedAt: string
  plan: PlanData
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function savePlanCache(plan: PlanData, savedAt = new Date()): void {
  try {
    storage()?.setItem(
      STORAGE_KEY,
      JSON.stringify({ savedAt: savedAt.toISOString(), plan } satisfies CachedPlan),
    )
  } catch {
    // A full or blocked storage must never stop the live plan from rendering.
  }
}

export function readPlanCache(): CachedPlan | null {
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const candidate = parsed as Partial<CachedPlan>
    if (typeof candidate.savedAt !== 'string') return null
    if (!candidate.plan || typeof candidate.plan !== 'object') return null
    if (typeof candidate.plan.date !== 'string') return null
    if (!Array.isArray(candidate.plan.blocks)) return null
    return { savedAt: candidate.savedAt, plan: candidate.plan as PlanData }
  } catch {
    return null
  }
}

export function clearPlanCache(): void {
  try {
    storage()?.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to do: the cache is best-effort by design.
  }
}
