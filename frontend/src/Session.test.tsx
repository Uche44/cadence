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

function sessionApi() {
  return installFakeApi({
    me: TEST_USER,
    onboarding: completeOnboarding(),
    plan: {
      state: 'ready',
      now_minute: 480,
      blocks: [
        {
          id: 'block-1',
          position: 0,
          title: 'Gentle walk',
          intensity: 'low',
          start_minute: 480,
          end_minute: 490,
          duration_minutes: 10,
          tags: ['walking'],
          linked_interest: 'Walking in nature',
          status: 'planned',
          can_start: true,
        },
      ],
    },
  })
}

function sessionCalls(fetchMock: ReturnType<typeof installFakeApi>) {
  return fetchMock.mock.calls.filter(
    ([url, init]) => String(url).includes('/api/sessions') && init?.method === 'POST',
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('session player', () => {
  it('advances through steps and records a skip when nothing was completed', async () => {
    const fetchMock = sessionApi()
    renderAt('/session/block-1')

    expect(await screen.findByText('Warm up gently')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /skip this step/i }))
    expect((await screen.findAllByText(/main movement/i)).length).toBeGreaterThan(0)

    await userEvent.click(screen.getByRole('button', { name: /skip this step/i }))
    await userEvent.click(screen.getByRole('button', { name: /skip this step/i }))

    expect(await screen.findByText('Session skipped')).toBeInTheDocument()
    const calls = sessionCalls(fetchMock)
    expect(calls).toHaveLength(1)
    expect(String(calls[0]?.[0])).toContain('/skip')
  })

  it('exits without saving and leaves the block planned', async () => {
    const fetchMock = sessionApi()
    renderAt('/session/block-1')

    await screen.findByText('Warm up gently')
    await userEvent.click(screen.getByRole('link', { name: /exit without saving/i }))

    expect(
      await screen.findByRole('heading', { level: 1, name: /today's timeline/i }),
    ).toBeInTheDocument()
    expect(sessionCalls(fetchMock)).toHaveLength(0)
  })
})
