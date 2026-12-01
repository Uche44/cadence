/** Evening wrap-up API client. */

import { request } from './auth'
import { localOffsetMinutes } from './checkin'

export type FeltRating = 'too_draining' | 'just_right' | 'had_energy'
export type WrapupOutcome = 'done' | 'skipped'

export interface WrapupBlock {
  id: string
  title: string
  status: 'planned' | 'done' | 'skipped'
  reason: string | null
}

export interface WrapupData {
  date: string
  locked: boolean
  felt_rating: FeltRating | null
  blocks: WrapupBlock[]
  done_count: number
  skipped_count: number
  planned_count: number
  total_count: number
  percent_complete: number
  skip_reasons: Record<string, string>
}

export interface OutcomeInput {
  block_id: string
  outcome: WrapupOutcome
  reason?: string
}

export async function fetchWrapup(offset = localOffsetMinutes()): Promise<WrapupData> {
  return request<WrapupData>(`/api/wrapup?utc_offset_minutes=${offset}`)
}

export async function saveWrapup(
  outcomes: OutcomeInput[],
  feltRating: FeltRating,
  offset = localOffsetMinutes(),
): Promise<WrapupData> {
  return request<WrapupData>(`/api/wrapup?utc_offset_minutes=${offset}`, {
    method: 'POST',
    body: JSON.stringify({ outcomes, felt_rating: feltRating }),
  })
}

export async function reopenDay(offset = localOffsetMinutes()): Promise<WrapupData> {
  return request<WrapupData>(`/api/wrapup/reopen?utc_offset_minutes=${offset}`, {
    method: 'POST',
  })
}
