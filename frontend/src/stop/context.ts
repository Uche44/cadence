import { createContext, useContext } from 'react'

import type { StopState } from '../api/stop'

export type StopStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface StopContextValue {
  status: StopStatus
  data: StopState | null
  error: string | null
  refresh: () => Promise<void>
  rest: () => Promise<StopState>
  addNote: (note: string) => Promise<StopState>
}

export const StopContext = createContext<StopContextValue | null>(null)

export function useStop(): StopContextValue {
  const value = useContext(StopContext)
  if (!value) {
    throw new Error('useStop must be used inside StopProvider')
  }
  return value
}
