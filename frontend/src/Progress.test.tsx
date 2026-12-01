import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { TEST_USER, completeOnboarding, installFakeApi } from './test/fakeApi'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const DAYS = [
  { date: '2026-11-23', status: 'active' as const, active_minutes: 10 },
  { date: '2026-11-24', status: 'rested' as const, active_minutes: 0 },
  { date: '2026-11-25', status: 'active' as const, active_minutes: 13 },
  { date: '2026-11-26', status: 'missed' as const, active_minutes: 0 },
  { date: '2026-11-27', status: 'active' as const, active_minutes: 10 },
  { date: '2026-11-28', status: 'pending' as const, active_minutes: 0 },
  { date: '2026-11-29', status: 'future' as const, active_minutes: 0 },
]

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('progress', () => {
  it('shows only completed minutes, a real streak, and a breakdown that adds to 100%', async () => {
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      progress: {
        streak_days: 3,
        active_minutes: 31,
        completed_sessions: 3,
        skipped_sessions: 1,
        pacing_rate: 75,
        breakdown: [
          { interest: 'Walking in nature', minutes: 14, percent: 45 },
          { interest: 'Music & dancing', minutes: 14, percent: 45 },
          { interest: 'Gardening', minutes: 3, percent: 10 },
        ],
        days: DAYS,
        has_data: true,
      },
    })
    renderAt('/progress')

    expect(await screen.findByText('3 days in rhythm')).toBeInTheDocument()
    expect(screen.getByText('31')).toBeInTheDocument()
    expect(screen.getByText('75%')).toBeInTheDocument()
    expect(screen.getByText('Walking in nature')).toBeInTheDocument()
    expect(screen.getAllByText('45%', { exact: false })).toHaveLength(2)
    expect(screen.getByText(/share of finished sessions/i)).toBeInTheDocument()
    expect(screen.queryByText(/clinical/i)).not.toBeInTheDocument()
  })
})
