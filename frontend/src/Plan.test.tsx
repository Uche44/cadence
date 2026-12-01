import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import type { PlanBlock, PlanData, PlanFallback } from './api/plan'
import { TEST_USER, completeOnboarding, installFakeApi, json } from './test/fakeApi'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

function savedCheckin() {
  return {
    exists: true,
    energy: 'steady' as const,
    commitments: [],
    windows: [{ start_minute: 480, end_minute: 540, duration_minutes: 60 }],
  }
}

function planBlock(overrides: Partial<PlanBlock> = {}): PlanBlock {
  const start = overrides.start_minute ?? 480
  const end = overrides.end_minute ?? start + 10
  const status = overrides.status ?? 'planned'
  return {
    id: `block-${start}-${end}`,
    position: 0,
    title: 'Gentle walk',
    intensity: 'low',
    start_minute: start,
    end_minute: end,
    duration_minutes: end - start,
    tags: ['walking'],
    linked_interest: 'Walking in nature',
    status,
    can_start: status === 'planned',
    ...overrides,
  }
}

function planData(overrides: Partial<PlanData> = {}): PlanData {
  const state = overrides.state ?? 'ready'
  const blocks = overrides.blocks ?? []
  const fallback = overrides.fallback ?? null
  const stale = overrides.stale ?? false
  const generatedAt = overrides.generated_at ?? '2026-11-28T08:00:00Z'

  return {
    date: '2026-11-28',
    state,
    message: null,
    empty_reason: null,
    blocks,
    commitments: [],
    windows: [],
    fallback,
    stale,
    generated_at: generatedAt,
    now_minute: 12 * 60,
    can_generate: false,
    ...overrides,
    locked: overrides.locked ?? false,
    summary: overrides.summary ?? {
      state,
      block_count: blocks.length,
      total_minutes: blocks.reduce((sum, block) => sum + block.duration_minutes, 0),
      completed_count: blocks.filter((block) => block.status === 'done').length,
      remaining_count: blocks.filter((block) => block.status === 'planned').length,
      fallback,
      stale,
      generated_at: generatedAt,
    },
  }
}

function planCalls(fetchMock: ReturnType<typeof installFakeApi>, method: string) {
  return fetchMock.mock.calls.filter(
    ([url, init]) => String(url).includes('/api/plan') && (init?.method ?? 'GET') === method,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('home plan states', () => {
  it('builds a plan automatically when none has been generated yet', async () => {
    let resolveGenerate: ((response: Response) => void) | null = null
    const fetchMock = installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      checkin: savedCheckin(),
      onGenerate: () =>
        new Promise<Response>((resolve) => {
          resolveGenerate = resolve
        }),
    })
    renderAt('/today')

    expect(await screen.findByText(/building your plan/i)).toBeInTheDocument()

    await act(async () => {
      resolveGenerate?.(
        json(
          planData({
            blocks: [
              planBlock({
                id: 'block-1',
                title: 'Gentle walk',
                start_minute: 480,
                end_minute: 490,
              }),
            ],
          }),
        ),
      )
    })

    expect(await screen.findByText(/1 short session today/i)).toBeInTheDocument()
    expect(screen.getByText(/10 min total/i)).toBeInTheDocument()
    expect(screen.getByText('Gentle walk')).toBeInTheDocument()
    expect(planCalls(fetchMock, 'POST')).toHaveLength(1)
  })

  it('derives the summary from the persisted blocks and explains a simpler plan', async () => {
    const fallback: PlanFallback = {
      reason: 'invalid_plan',
      message: 'We kept the plan simpler today so every block stays safe.',
    }
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: {
        state: 'ready',
        fallback,
        blocks: [
          planBlock({ id: 'block-1', start_minute: 480, end_minute: 490, title: 'Seated march' }),
          planBlock({
            id: 'block-2',
            start_minute: 600,
            end_minute: 615,
            title: 'Garden stretch',
            status: 'done',
          }),
        ],
      },
    })
    renderAt('/today')

    expect(await screen.findByText('A simpler plan today')).toBeInTheDocument()
    expect(screen.getByText(fallback.message)).toBeInTheDocument()
    expect(screen.getByText(/2 short sessions today/i)).toBeInTheDocument()
    expect(screen.getByText(/25 min total/i)).toBeInTheDocument()
    expect(screen.getByText(/1 done, 1 to go/i)).toBeInTheDocument()
  })

  it('explains that there is no free window and never calls the provider', async () => {
    const fetchMock = installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: { state: 'empty', empty_reason: 'no_free_windows' },
    })
    renderAt('/today')

    expect(await screen.findByText('No free time for a session')).toBeInTheDocument()
    expect(
      screen.getByText(/there is no free window left today for a safe session/i),
    ).toBeInTheDocument()
    expect(planCalls(fetchMock, 'POST')).toHaveLength(0)
  })

  it('asks for a check-in instead of building a plan', async () => {
    const fetchMock = installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: { state: 'no_checkin' },
    })
    renderAt('/today')

    expect(await screen.findByText('Start with a morning check-in')).toBeInTheDocument()
    expect(planCalls(fetchMock, 'POST')).toHaveLength(0)
  })

  it('shows a neutral failure and retries the build', async () => {
    let attempts = 0
    const fetchMock = installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      checkin: savedCheckin(),
      onGenerate: () => {
        attempts += 1
        if (attempts === 1) return json({ detail: 'The provider timed out.' }, 503)
        return json(
          planData({
            blocks: [planBlock({ id: 'block-1', start_minute: 480, end_minute: 490 })],
          }),
        )
      },
    })
    renderAt('/today')

    expect(await screen.findByText(/we could not build your plan just now/i)).toBeInTheDocument()
    expect(screen.queryByText(/provider/i)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(await screen.findByText(/1 short session today/i)).toBeInTheDocument()
    expect(planCalls(fetchMock, 'POST')).toHaveLength(2)
  })
})

describe('plan timeline', () => {
  it('orders commitments and sessions chronologically', async () => {
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: {
        state: 'ready',
        blocks: [
          planBlock({ id: 'block-1', start_minute: 480, end_minute: 490, title: 'Morning walk' }),
          planBlock({
            id: 'block-2',
            start_minute: 720,
            end_minute: 735,
            title: 'Evening stretch',
          }),
        ],
        commitments: [{ id: 'commit-1', label: 'School run', start_minute: 600, end_minute: 660 }],
      },
    })
    renderAt('/plan')

    await screen.findByText('Morning walk')
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('Morning walk')
    expect(items[1]).toHaveTextContent('School run')
    expect(items[2]).toHaveTextContent('Evening stretch')
  })

  it('shows commitments as context without offering a start action', async () => {
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: {
        state: 'ready',
        blocks: [
          planBlock({ id: 'block-1', start_minute: 480, end_minute: 490, title: 'Morning walk' }),
        ],
        commitments: [{ id: 'commit-1', label: 'School run', start_minute: 600, end_minute: 660 }],
      },
    })
    renderAt('/plan')

    await screen.findByText('School run')
    const commitment = screen.getByText('School run').closest('li')
    expect(commitment).not.toBeNull()
    expect(
      within(commitment as HTMLElement).getByText(/no session is scheduled here/i),
    ).toBeInTheDocument()
    expect(
      within(commitment as HTMLElement).queryByRole('button', { name: /start/i }),
    ).not.toBeInTheDocument()

    expect(screen.getByRole('button', { name: /start/i })).toBeInTheDocument()
  })

  it('never offers a start action for a block whose time has passed', async () => {
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: {
        state: 'ready',
        now_minute: 600,
        blocks: [
          planBlock({
            id: 'past',
            title: 'Morning walk',
            start_minute: 480,
            end_minute: 490,
            can_start: false,
          }),
          planBlock({
            id: 'future',
            title: 'Evening stretch',
            start_minute: 720,
            end_minute: 735,
            can_start: true,
          }),
        ],
      },
    })
    renderAt('/plan')

    await screen.findByText('Time passed')
    const past = screen.getByText('Morning walk').closest('li') as HTMLElement
    expect(within(past).getByText('Time passed')).toBeInTheDocument()
    expect(within(past).queryByRole('button', { name: /start/i })).not.toBeInTheDocument()

    const future = screen.getByText('Evening stretch').closest('li') as HTMLElement
    expect(within(future).getByRole('button', { name: /start/i })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /start/i })).toHaveLength(1)
  })

  it('offers a manual build when the plan has never been generated', async () => {
    const fetchMock = installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: { state: 'empty', empty_reason: 'not_generated' },
      generatedPlan: {
        state: 'ready',
        blocks: [planBlock({ id: 'block-1', start_minute: 480, end_minute: 490 })],
      },
    })
    renderAt('/plan')

    expect(await screen.findByText('No plan yet')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /build today's plan/i }))

    expect(await screen.findByText('Gentle walk')).toBeInTheDocument()
    expect(screen.getByText(/1 gentle session/i)).toBeInTheDocument()
    expect(planCalls(fetchMock, 'POST')).toHaveLength(1)
  })

  it('offers a rebuild for a stale plan and replaces it', async () => {
    const fetchMock = installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: {
        state: 'ready',
        stale: true,
        message: 'Your limits changed since this plan was built. Build a fresh plan to match them.',
        blocks: [planBlock({ id: 'old', start_minute: 480, end_minute: 490, title: 'Old walk' })],
      },
      generatedPlan: {
        state: 'ready',
        blocks: [planBlock({ id: 'new', start_minute: 720, end_minute: 730, title: 'Fresh walk' })],
      },
    })
    renderAt('/plan')

    expect(await screen.findByText(/your limits changed since this plan/i)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /build a fresh plan/i }))

    expect(await screen.findByText('Fresh walk')).toBeInTheDocument()
    expect(screen.queryByText('Old walk')).not.toBeInTheDocument()
    expect(planCalls(fetchMock, 'POST')).toHaveLength(1)
  })

  it('explains when free windows are too short instead of building', async () => {
    const fetchMock = installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: { state: 'empty', empty_reason: 'windows_too_short' },
    })
    renderAt('/plan')

    expect(await screen.findByText('No free time for a session')).toBeInTheDocument()
    expect(
      screen.getByText(/free windows are shorter than the minimum safe session/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /build today's plan/i })).not.toBeInTheDocument()
    expect(planCalls(fetchMock, 'POST')).toHaveLength(0)
  })
})

describe('offline plan', () => {
  it('shows the last saved plan as a read-only copy, never as today', async () => {
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      plan: {
        state: 'ready',
        blocks: [
          planBlock({ id: 'block-1', start_minute: 480, end_minute: 490, title: 'Saved walk' }),
        ],
      },
    })

    const first = renderAt('/plan')
    expect(await screen.findByText('Saved walk')).toBeInTheDocument()
    first.unmount()

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    renderAt('/plan')

    expect(await screen.findByText('Offline copy')).toBeInTheDocument()
    expect(screen.getByText(/not today's current plan/i)).toBeInTheDocument()
    expect(screen.getByText('Saved walk')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /start/i })).not.toBeInTheDocument()
    expect(screen.getAllByText('Saved copy').length).toBeGreaterThan(0)
  })
})
