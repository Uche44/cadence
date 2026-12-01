/** Today's plan API client. */

import { request } from './auth'
import { localOffsetMinutes } from './checkin'

export type PlanState = 'no_checkin' | 'blocked' | 'stopped' | 'empty' | 'ready' | 'complete'
export type PlanEmptyReason = 'not_generated' | 'no_free_windows' | 'windows_too_short'
export type BlockStatus = 'planned' | 'done' | 'skipped'
export type ReplanReason = 'energy_dropped' | 'five_minutes' | 'shift_ran_late'

export interface PlanBlock {
  id: string
  position: number
  title: string
  intensity: string
  start_minute: number
  end_minute: number
  duration_minutes: number
  tags: string[]
  linked_interest: string | null
  status: BlockStatus
  can_start: boolean
}

export interface PlanCommitment {
  id: string
  label: string
  start_minute: number
  end_minute: number
}

export interface PlanWindow {
  start_minute: number
  end_minute: number
  duration_minutes: number
}

export interface PlanFallback {
  reason: string
  message: string
}

export interface PlanSummary {
  state: PlanState
  block_count: number
  total_minutes: number
  completed_count: number
  remaining_count: number
  fallback: PlanFallback | null
  stale: boolean
  generated_at: string | null
}

export interface PlanData {
  date: string
  state: PlanState
  message: string | null
  empty_reason: PlanEmptyReason | null
  summary: PlanSummary
  blocks: PlanBlock[]
  commitments: PlanCommitment[]
  windows: PlanWindow[]
  fallback: PlanFallback | null
  stale: boolean
  generated_at: string | null
  now_minute: number
  can_generate: boolean
  locked: boolean
}

export async function fetchPlan(offset = localOffsetMinutes()): Promise<PlanData> {
  return request<PlanData>(`/api/plan?utc_offset_minutes=${offset}`)
}

export async function generatePlan(
  offset = localOffsetMinutes(),
  reason?: ReplanReason,
): Promise<PlanData> {
  return request<PlanData>(`/api/plan?utc_offset_minutes=${offset}`, {
    method: 'POST',
    body: reason ? JSON.stringify({ reason }) : undefined,
  })
}
