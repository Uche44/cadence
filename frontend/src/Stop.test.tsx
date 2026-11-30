import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { TEST_USER, completeOnboarding, installFakeApi } from './test/fakeApi'

const STOPPED = { stoppedAt: '2026-11-28T09:00:00Z' }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('red-flag stop path', () => {
  it('takes a red-flag check-in to the stop screen with no movement advice', async () => {
    installFakeApi({ me: TEST_USER, onboarding: completeOnboarding() })
    renderAt('/checkin')

    await screen.findByRole('heading', { level: 1, name: /good morning/i })
    await userEvent.click(screen.getByRole('radio', { name: /steady/i }))
    await userEvent.click(screen.getByRole('button', { name: /chest pain or pressure/i }))
    await userEvent.click(await screen.findByRole('button', { name: /save and rest today/i }))

    expect(
      await screen.findByRole('heading', { level: 1, name: /let's pause for today/i }),
    ).toBeInTheDocument()
    expect(screen.getByText(/safety protocol active/i)).toBeInTheDocument()
    expect(screen.getByText(/if you are experiencing any of/i)).toBeInTheDocument()
    expect(screen.getByText(/chest pain, pressure or tightness/i)).toBeInTheDocument()

    expect(screen.queryByText(/try this instead/i)).not.toBeInTheDocument()
    expect(within(screen.getByRole('main')).queryByText(/exercise/i)).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /i'm feeling better, rest for today/i }),
    ).toBeInTheDocument()
  })

  it('shows an emergency contact with a dialable tel link', async () => {
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(
        {},
        {
          emergency_contact_name: 'David Jenkins',
          emergency_contact_phone: '(555) 019-2834',
          emergency_contact_relationship: 'Spouse',
        },
      ),
      stop: STOPPED,
    })
    renderAt('/stop')

    const call = await screen.findByRole('link', { name: /quick dial david jenkins/i })

    expect(call).toHaveAttribute('href', 'tel:5550192834')
    expect(screen.getByText(/spouse/i)).toBeInTheDocument()
    expect(screen.getByText(/\(555\) 019-2834/)).toBeInTheDocument()
  })

  it('falls back to explicit local emergency-services guidance', async () => {
    installFakeApi({ me: TEST_USER, onboarding: completeOnboarding(), stop: STOPPED })
    renderAt('/stop')

    expect(
      await screen.findByText(/call your local emergency services number now/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /add an emergency contact/i })).toHaveAttribute(
      'href',
      '/profile',
    )
  })

  it('cannot be bypassed by navigating to today or the plan', async () => {
    installFakeApi({ me: TEST_USER, onboarding: completeOnboarding(), stop: STOPPED })

    const today = renderAt('/today')
    expect(
      await screen.findByRole('heading', { level: 1, name: /let's pause for today/i }),
    ).toBeInTheDocument()
    today.unmount()

    renderAt('/plan')
    expect(
      await screen.findByRole('heading', { level: 1, name: /let's pause for today/i }),
    ).toBeInTheDocument()
  })

  it('closes the day as rested without a completion or streak penalty', async () => {
    installFakeApi({ me: TEST_USER, onboarding: completeOnboarding(), stop: STOPPED })
    renderAt('/stop')

    await userEvent.click(
      await screen.findByRole('button', { name: /i'm feeling better, rest for today/i }),
    )

    expect(
      await screen.findByRole('heading', { level: 1, name: /rest saved for today/i }),
    ).toBeInTheDocument()
    expect(screen.getByText(/no completion, skip, or streak change/i)).toBeInTheDocument()
  })

  it('saves a symptom note with a timestamp and keeps it on the screen', async () => {
    installFakeApi({ me: TEST_USER, onboarding: completeOnboarding(), stop: STOPPED })
    renderAt('/stop')

    const note = await screen.findByLabelText(/what did you notice/i)
    await userEvent.type(note, 'Chest tightness when I stood up.')
    await userEvent.click(screen.getByRole('button', { name: /save note/i }))

    expect(await screen.findByText(/chest tightness when i stood up\./i)).toBeInTheDocument()
    expect(screen.getByText(/note saved with today's timestamp/i)).toBeInTheDocument()
  })

  it('lets a fresh check-in without a red flag reopen the day', async () => {
    installFakeApi({
      me: TEST_USER,
      onboarding: completeOnboarding(),
      stop: { stoppedAt: STOPPED.stoppedAt },
    })
    renderAt('/checkin')

    await screen.findByRole('heading', { level: 1, name: /good morning/i })
    await userEvent.click(screen.getByRole('radio', { name: /steady/i }))
    await userEvent.click(screen.getByRole('button', { name: /save today's check-in/i }))

    expect(
      await screen.findByRole('heading', { level: 1, name: /your day, at your pace/i }),
    ).toBeInTheDocument()
  })

  it('saves an emergency contact from the profile and shows it on the stop screen', async () => {
    installFakeApi({ me: TEST_USER, onboarding: completeOnboarding(), stop: STOPPED })
    const profile = renderAt('/profile')

    await screen.findByRole('heading', { level: 1, name: /your setup/i })
    await userEvent.type(screen.getByLabelText('Name'), 'David Jenkins')
    await userEvent.type(screen.getByLabelText('Relationship'), 'Spouse')
    await userEvent.type(screen.getByLabelText('Phone'), '(555) 019-2834')
    await userEvent.click(screen.getByRole('button', { name: /save emergency contact/i }))

    expect(await screen.findByText(/emergency contact saved/i)).toBeInTheDocument()
    profile.unmount()

    renderAt('/stop')
    const call = await screen.findByRole('link', { name: /quick dial david jenkins/i })
    expect(call).toHaveAttribute('href', 'tel:5550192834')
  })
})
