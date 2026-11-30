/** Red-flag stop API client. */

import { request } from './auth'
import { localOffsetMinutes } from './checkin'

export interface StopEmergencyContact {
  name: string
  relationship: string | null
  phone: string
  tel: string
}

export interface SymptomNote {
  id: string
  note: string
  recorded_at: string
}

export interface StopState {
  date: string
  active: boolean
  rested: boolean
  stopped_at: string | null
  rested_at: string | null
  checkin_id: string | null
  red_flag_symptoms: string[]
  matched: string[]
  guidance: string
  emergency_contact: StopEmergencyContact | null
  emergency_guidance: string
  notes: SymptomNote[]
}

export async function fetchStopState(offset = localOffsetMinutes()): Promise<StopState> {
  return request<StopState>(`/api/stop?utc_offset_minutes=${offset}`)
}

export async function restForToday(offset = localOffsetMinutes()): Promise<StopState> {
  return request<StopState>(`/api/stop/rest?utc_offset_minutes=${offset}`, {
    method: 'POST',
  })
}

export async function saveSymptomNote(
  note: string,
  offset = localOffsetMinutes(),
): Promise<StopState> {
  return request<StopState>(`/api/stop/notes?utc_offset_minutes=${offset}`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  })
}
