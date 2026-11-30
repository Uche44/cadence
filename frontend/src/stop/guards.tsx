import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'

import { PillButton } from '../components/PillButton'
import { useStop } from './context'

function CheckingStop() {
  return (
    <p className="py-8 text-center text-body-md text-muted" role="status">
      Checking today…
    </p>
  )
}

/**
 * Routes that could offer movement are closed while a stop is active.
 *
 * `/stop`, `/checkin`, and `/profile` stay reachable on purpose: the user must
 * be able to see the stop, re-check in if the red flag has passed, and add an
 * emergency contact. Nothing that could present a session gets through.
 */
export function RequireNotStopped({ children }: { children: ReactNode }) {
  const { status, data, error, refresh } = useStop()

  if (status === 'idle' || status === 'loading') {
    return <CheckingStop />
  }

  if (status === 'error' || !data) {
    return (
      <div className="flex flex-col items-start gap-4 py-6">
        <p className="text-body-md text-muted" role="alert">
          {error ?? 'We could not check whether today is stopped.'}
        </p>
        <PillButton variant="secondary" onClick={() => void refresh()}>
          Try again
        </PillButton>
      </div>
    )
  }

  if (data.active) {
    return <Navigate to="/stop" replace />
  }

  return <>{children}</>
}
