/** Progress API client. */

import { request } from './auth'
import { localOffsetMinutes } from './checkin'

export type DayStatus = 'active' | 'rested' | 'missed' | 'pending' | 'future'

export interface BreakdownSlice {
  interest: string
  minutes: number
  percent: number
}

export interface ProgressDay {
  date: string
  status: DayStatus
  active_minutes: number
}

export interface ProgressData {
  today: string
  week_start: string
  week_end: string
  streak_days: number
  active_minutes: number
  completed_sessions: number
  skipped_sessions: number
  pacing_rate: number
  pacing_definition: string
  breakdown: BreakdownSlice[]
  days: ProgressDay[]
  has_data: boolean
  insight: string | null
}

export async function fetchProgress(offset = localOffsetMinutes()): Promise<ProgressData> {
  return request<ProgressData>(`/api/progress?utc_offset_minutes=${offset}`)
}
