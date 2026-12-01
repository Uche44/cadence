/** Session player API client. */

import { request } from './auth'
import { localOffsetMinutes } from './checkin'

export interface SessionResult {
  block_id: string
  status: string
  elapsed_seconds: number | null
}

export async function completeBlock(
  blockId: string,
  elapsedSeconds: number,
  offset = localOffsetMinutes(),
): Promise<SessionResult> {
  return request<SessionResult>(`/api/sessions/${blockId}/complete?utc_offset_minutes=${offset}`, {
    method: 'POST',
    body: JSON.stringify({ elapsed_seconds: Math.max(0, Math.round(elapsedSeconds)) }),
  })
}

export async function skipBlock(
  blockId: string,
  offset = localOffsetMinutes(),
): Promise<SessionResult> {
  return request<SessionResult>(`/api/sessions/${blockId}/skip?utc_offset_minutes=${offset}`, {
    method: 'POST',
  })
}
