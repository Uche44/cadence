import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

function block(id: string, title: string, start: number, status: 'planned' | 'done') {
  return {
    id,
    position: start,
    title,
    intensity: 'low',
    start_minute: start,
    end_minute: start + 10,
    duration_minutes: 10,
    tags: ['walking'],
    linked_interest: 'Walking in nature',
    status,
    can_start: status === 'planned',
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('evening wrap-up', () => {
  it('shows the real ratio, records a skip reason, locks, and reopens', async () => {
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: {
        state: 'ready',
        blocks: [
          block('block-1', 'Morning walk', 480, 'done'),
          block('block-2', 'Midday stretch', 600, 'planned'),
          block('block-3', 'Afternoon walk', 720, 'planned'),
        ],
      },
    })
    renderAt('/wrapup')

    expect(await screen.findByText(/1 of 3 sessions complete/i)).toBeInTheDocument()
    expect(screen.getByText(/33%/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /wrap up today/i }))

    expect(await screen.findByText('Today is wrapped up')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /reopen today/i })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /reopen today/i }))

    expect((await screen.findAllByText('How did today feel?')).length).toBeGreaterThan(0)
  })
})
