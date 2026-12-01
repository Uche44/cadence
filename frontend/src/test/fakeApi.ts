import { vi } from 'vitest'

import type { AuthUser } from '../api/auth'
import type {
  CheckinData,
  CheckinStop,
  CheckinWindow,
  Commitment,
  CommitmentInput,
  Energy,
  SymptomOption,
} from '../api/checkin'
import type { OnboardingData, OnboardingOption, OnboardingRules } from '../api/onboarding'
import type { ProgressData } from '../api/progress'
import type {
  PlanBlock,
  PlanCommitment,
  PlanData,
  PlanEmptyReason,
  PlanFallback,
  PlanSummary,
} from '../api/plan'
import type { StopState, SymptomNote } from '../api/stop'

export const TEST_USER: AuthUser = {
  id: 'user-1',
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

export function noContent(): Response {
  return new Response(null, { status: 204 })
}

const BASELINE_RULES: OnboardingRules = {
  pack_ids: ['baseline'],
  max_intensity: 'moderate',
  max_block_minutes: 30,
  min_block_minutes: 5,
  max_daily_minutes: 60,
  blocked_tags: [],
  red_flags: ['chest pain, pressure or tightness'],
  sources: ['WHO 2020 Guidelines on physical activity and sedentary behaviour'],
  guidance: [],
  requires_doctor_clearance: false,
  is_conservative: false,
  notices: [],
  fingerprint: 'baseline-fingerprint',
}

const CONDITION_OPTIONS: OnboardingOption[] = [
  {
    key: 'Type 2 diabetes',
    label: 'Type 2 Diabetes',
    description: 'Targeting glucose uptake after meals',
    emoji: '',
    icon: 'droplet',
  },
  {
    key: 'Hypertension',
    label: 'Hypertension',
    description: 'Lowers resting blood pressure',
    emoji: '',
    icon: 'heart',
  },
  {
    key: 'Chronic low back pain / mild arthritis',
    label: 'Chronic back pain / arthritis',
    description: 'Spine decompression & joint mobility',
    emoji: '',
    icon: 'back',
  },
  {
    key: 'Other chronic condition',
    label: 'Other chronic condition',
    description: 'Add auto-immune, respiratory, or other',
    emoji: '',
    icon: 'plus',
  },
  {
    key: 'none',
    label: 'No condition - just stay fit',
    description: 'General fitness guidance, no clearance needed',
    emoji: '',
    icon: 'leaf',
  },
]

const INTEREST_OPTIONS: OnboardingOption[] = [
  {
    key: 'Music & dancing',
    label: 'Music & dancing',
    description: 'Rhythm, joy, effortless cardio',
    emoji: '💃',
    icon: '',
  },
  {
    key: 'Walking in nature',
    label: 'Walking in nature',
    description: 'Fresh air, birdsong & calm strides',
    emoji: '🌿',
    icon: '',
  },
  {
    key: 'Gardening',
    label: 'Gardening',
    description: 'Potting, tending & gentle squats',
    emoji: '🌱',
    icon: '',
  },
  {
    key: 'Swimming & water aerobics',
    label: 'Swimming & water aerobics',
    description: 'Zero joint pressure, soothing float',
    emoji: '🏊‍♀️',
    icon: '',
  },
  {
    key: 'Phone calls with friends',
    label: 'Phone calls with friends',
    description: 'Walking laps while catching up',
    emoji: '📞',
    icon: '',
  },
  {
    key: 'Watching favorite TV / shows',
    label: 'Watching favorite TV / shows',
    description: 'Commercial break stretching',
    emoji: '📺',
    icon: '',
  },
  {
    key: 'Cooking & baking',
    label: 'Cooking & baking',
    description: 'Kitchen mobility & posture shifts',
    emoji: '🍲',
    icon: '',
  },
  {
    key: 'Prayer & quiet meditation',
    label: 'Prayer & quiet meditation',
    description: 'Deep diaphragm breathing & release',
    emoji: '🧘',
    icon: '',
  },
  {
    key: 'Gentle stretching in bed',
    label: 'Gentle stretching in bed',
    description: 'Morning waking & spine alignment',
    emoji: '🛏️',
    icon: '',
  },
]

const EQUIPMENT_OPTIONS: OnboardingOption[] = [
  {
    key: 'bodyweight',
    label: 'None / Bodyweight only',
    description: 'Gentle bed & floor-friendly flows',
    emoji: '',
    icon: 'bodyweight',
  },
  {
    key: 'resistance bands',
    label: 'Resistance loop bands',
    description: 'Low-impact joint stabilizing',
    emoji: '',
    icon: 'bands',
  },
  {
    key: 'light dumbbells',
    label: 'Light dumbbells (2-5 lbs)',
    description: 'Progressive bone density support',
    emoji: '',
    icon: 'dumbbell',
  },
  {
    key: 'walking pad',
    label: 'Walking pad / Gym access',
    description: 'Controlled micro-pacing options',
    emoji: '',
    icon: 'walk',
  },
]

const COMPLETE_PROFILE: OnboardingData['profile'] = {
  conditions: [],
  interests: ['Music & dancing', 'Walking in nature', 'Gardening'],
  equipment: ['bodyweight'],
  wake_minute: 390,
  bed_minute: 1335,
  doctor_clearance: false,
  emergency_contact_name: null,
  emergency_contact_phone: null,
  emergency_contact_relationship: null,
}

export function completeOnboarding(
  overrides: Partial<OnboardingData> = {},
  profile: Partial<OnboardingData['profile']> = {},
): OnboardingData {
  return {
    completed_step: 4,
    resume_step: 4,
    completed: true,
    profile: { ...COMPLETE_PROFILE, ...profile },
    rules: BASELINE_RULES,
    eligible_exercises: [
      {
        id: 'chair_march',
        label: 'Seated or chair marching',
        tags: ['walking', 'mobility'],
        requires: [],
        floor_based: false,
      },
      {
        id: 'floor_bridge',
        label: 'Floor glute bridge',
        tags: ['floor', 'strength'],
        requires: ['bodyweight'],
        floor_based: true,
      },
    ],
    consent: {
      version: '2026-11',
      accepted: true,
      accepted_at: '2026-11-26T09:00:00Z',
    },
    planning: { ready: true, blocked_reason: null, message: null },
    options: {
      conditions: CONDITION_OPTIONS,
      interests: INTEREST_OPTIONS,
      equipment: EQUIPMENT_OPTIONS,
    },
    ...overrides,
  }
}

export function incompleteOnboarding(
  completedStep = 0,
  overrides: Partial<OnboardingData> = {},
  profile: Partial<OnboardingData['profile']> = {},
): OnboardingData {
  const base = completeOnboarding(overrides, profile)
  return {
    ...base,
    completed_step: completedStep,
    resume_step: Math.min(completedStep + 1, 4),
    completed: false,
    consent: { version: '2026-11', accepted: false, accepted_at: null },
    planning: {
      ready: false,
      blocked_reason: 'onboarding',
      message: 'Finish the four setup steps before we build a plan.',
    },
  }
}

interface FakeApiOptions {
  /** Who the session check should report. `null` means signed out. */
  me?: AuthUser | null
  /** The onboarding state to serve. Defaults to complete once signed in. */
  onboarding?: OnboardingData
  /** Seed a saved morning check-in. Omit to start the day unchecked. */
  checkin?: Partial<CheckinData>
  /** Start the fake day already stopped or rested. */
  stop?: {
    stoppedAt?: string | null
    restedAt?: string | null
    notes?: SymptomNote[]
  }
  /** The plan the first GET should serve. Omit to derive it from the check-in. */
  plan?: Partial<PlanData>
  /** The plan a POST should serve. Omit to generate one from the free windows. */
  generatedPlan?: Partial<PlanData>
  /** Replace the POST response entirely, for failure-state tests. */
  onGenerate?: () => Response | Promise<Response>
  /** Progress totals to serve. Omit for an honest empty week. */
  progress?: Partial<ProgressData>
  onLogin?: () => Response
  onSignup?: () => Response
}

const SYMPTOM_OPTIONS: SymptomOption[] = [
  {
    key: 'slept_badly',
    label: 'Slept badly',
    description: 'Rest was broken or short',
    red_flag: false,
  },
  {
    key: 'sore',
    label: 'Feeling sore',
    description: 'Muscles or joints are tender',
    red_flag: false,
  },
  { key: 'stiff', label: 'Stiff joints', description: 'Movement feels sticky', red_flag: false },
  {
    key: 'anxious',
    label: 'Feeling anxious',
    description: 'Stress is running high',
    red_flag: false,
  },
  {
    key: 'night_shift',
    label: 'Shift work / night shift',
    description: 'An odd start',
    red_flag: false,
  },
  { key: 'traveling', label: 'Traveling', description: 'Away from routine', red_flag: false },
  {
    key: 'dizziness',
    label: 'Dizziness / off-balance',
    description: 'Dizzy or unsteady',
    red_flag: true,
  },
  {
    key: 'chest_pain',
    label: 'Chest pain or pressure',
    description: 'Pain or tightness',
    red_flag: true,
  },
  {
    key: 'breathless',
    label: 'Shortness of breath',
    description: 'Breathless at rest',
    red_flag: true,
  },
  {
    key: 'faint',
    label: 'Fainting or near-fainting',
    description: 'You fainted or almost did',
    red_flag: true,
  },
  {
    key: 'leg_weakness',
    label: 'Numbness or weakness in legs',
    description: 'New numbness or weakness',
    red_flag: true,
  },
  {
    key: 'shaky',
    label: 'Shakiness or confusion',
    description: 'Shaky or confused',
    red_flag: true,
  },
  { key: 'vision', label: 'Blurred vision', description: 'New blurring', red_flag: true },
  {
    key: 'foot_wound',
    label: 'Foot wound getting worse',
    description: 'A worsening wound',
    red_flag: true,
  },
  { key: 'none', label: 'None / feeling good', description: 'Nothing unusual', red_flag: false },
]

const RED_FLAG_MATCHES: Record<string, string> = {
  'Chest pain or pressure': 'chest pain, pressure or tightness',
  'Dizziness / off-balance': 'sudden dizziness or lightheadedness',
  'Shortness of breath': 'severe shortness of breath at rest',
  'Fainting or near-fainting': 'fainting or near-fainting',
  'Numbness or weakness in legs': 'progressive weakness in one or both legs',
  'Shakiness or confusion': 'shakiness, sweating or confusion that could be low blood sugar',
  'Blurred vision': 'sudden blurred vision',
  'Foot wound getting worse': 'a foot wound or blister that is getting worse',
}

function stopFor(symptoms: string[]): CheckinStop | null {
  const matched = symptoms
    .map((symptom) => RED_FLAG_MATCHES[symptom])
    .filter((value): value is string => Boolean(value))
  if (matched.length === 0) return null
  return {
    matched: [...new Set(matched)],
    guidance:
      'Stop for today. If these symptoms are severe, or do not settle within a few minutes, seek medical help.',
  }
}

function freeWindows(
  commitments: CommitmentInput[],
  dayStart: number,
  dayEnd: number,
): CheckinWindow[] {
  const spans = commitments
    .filter((commitment) => commitment.end_minute > commitment.start_minute)
    .map(
      (commitment) =>
        [Math.max(dayStart, commitment.start_minute), Math.min(dayEnd, commitment.end_minute)] as [
          number,
          number,
        ],
    )
    .filter(([startMinute, endMinute]) => endMinute > startMinute)
    .sort((left, right) => left[0] - right[0])

  const merged: [number, number][] = []
  for (const [startMinute, endMinute] of spans) {
    const last = merged.at(-1)
    if (last && startMinute <= last[1]) {
      last[1] = Math.max(last[1], endMinute)
    } else {
      merged.push([startMinute, endMinute])
    }
  }

  const windows: CheckinWindow[] = []
  let cursor = dayStart
  for (const [startMinute, endMinute] of merged) {
    if (startMinute - cursor >= 5) {
      windows.push({
        start_minute: cursor,
        end_minute: startMinute,
        duration_minutes: startMinute - cursor,
      })
    }
    cursor = Math.max(cursor, endMinute)
  }
  if (dayEnd - cursor >= 5) {
    windows.push({
      start_minute: cursor,
      end_minute: dayEnd,
      duration_minutes: dayEnd - cursor,
    })
  }
  return windows
}

/**
 * A small stand-in for the API, so screen tests exercise real request shapes
 * instead of mocking the client module out of existence.
 */
export function installFakeApi({
  me = null,
  onboarding,
  checkin: checkinSeed,
  stop: stopSeed,
  plan: planSeed,
  generatedPlan,
  progress: progressSeed,
  onGenerate,
  onLogin,
  onSignup,
}: FakeApiOptions = {}) {
  let signedIn = me !== null
  let state: OnboardingData | null = onboarding ?? null
  let checkin: CheckinData | null = null
  let commitmentCounter = 0
  let noteCounter = 0
  let planGenerated = false
  let wrapupLocked = false
  let wrapupFelt: string | null = null
  let stop = {
    stoppedAt: stopSeed?.stoppedAt ?? null,
    restedAt: stopSeed?.restedAt ?? null,
    notes: stopSeed?.notes ?? [],
  }

  const current = (): OnboardingData => {
    if (!state) state = completeOnboarding()
    return state
  }

  const checkinState = (): CheckinData => {
    if (checkin) return { ...checkin, planning: current().planning }
    const onboardingState = current()
    const base: CheckinData = {
      date: '2026-11-28',
      exists: false,
      energy: null,
      symptoms: [],
      notes: null,
      commitments: [],
      windows: freeWindows(
        [],
        onboardingState.profile.wake_minute,
        onboardingState.profile.bed_minute,
      ),
      day_start_minute: onboardingState.profile.wake_minute,
      day_end_minute: onboardingState.profile.bed_minute,
      red_flag: null,
      red_flag_symptoms: onboardingState.rules.red_flags,
      options: { symptoms: SYMPTOM_OPTIONS },
      planning: onboardingState.planning,
    }
    if (checkinSeed) {
      return { ...base, ...checkinSeed, planning: onboardingState.planning }
    }
    return base
  }

  const planBlock = (overrides: Partial<PlanBlock>): PlanBlock => {
    const start = overrides.start_minute ?? 480
    const end = overrides.end_minute ?? start + 10
    const status = overrides.status ?? 'planned'
    return {
      id: overrides.id ?? `block-${start}-${end}`,
      position: overrides.position ?? 0,
      title: overrides.title ?? 'Gentle walk',
      intensity: overrides.intensity ?? 'low',
      start_minute: start,
      end_minute: end,
      duration_minutes: overrides.duration_minutes ?? end - start,
      tags: overrides.tags ?? ['walking'],
      linked_interest: overrides.linked_interest ?? 'Walking in nature',
      status,
      can_start: overrides.can_start ?? status === 'planned',
    }
  }

  const defaultBlocks = (): PlanBlock[] => {
    const base = checkinState()
    const window =
      base.windows.find((item) => item.duration_minutes >= 10) ??
      base.windows.find((item) => item.duration_minutes >= 5)
    if (!window) return []
    const end = Math.min(window.start_minute + 10, window.end_minute)
    return [
      planBlock({
        id: 'block-1',
        position: 0,
        start_minute: window.start_minute,
        end_minute: end,
      }),
    ]
  }

  const defaultEmptyReason = (): PlanEmptyReason => {
    const base = checkinState()
    if (!base.exists) return 'not_generated'
    if (base.windows.length === 0) return 'no_free_windows'
    return 'not_generated'
  }

  const defaultMessage = (
    state: PlanData['state'],
    reason: PlanEmptyReason | null,
  ): string | null => {
    if (state === 'blocked') return current().planning.message
    if (state === 'no_checkin') {
      return 'Start with a morning check-in so we know your energy and the time you have today.'
    }
    if (state === 'stopped') return 'Today is closed for movement. Rest is the plan.'
    if (state === 'empty') {
      if (reason === 'no_free_windows') {
        return 'There is no free window left today for a safe session.'
      }
      if (reason === 'windows_too_short') {
        return "Today's free windows are shorter than the minimum safe session."
      }
      return "Your plan has not been built yet. We can build it from today's free time."
    }
    return null
  }

  const summaryFor = (fields: {
    state: PlanData['state']
    blocks: PlanBlock[]
    fallback: PlanFallback | null
    stale: boolean
    generated_at: string | null
  }): PlanSummary => ({
    state: fields.state,
    block_count: fields.blocks.length,
    total_minutes: fields.blocks.reduce((sum, block) => sum + block.duration_minutes, 0),
    completed_count: fields.blocks.filter((block) => block.status === 'done').length,
    remaining_count: fields.blocks.filter((block) => block.status === 'planned').length,
    fallback: fields.fallback,
    stale: fields.stale,
    generated_at: fields.generated_at,
  })

  const withPlanDefaults = (partial: Partial<PlanData>): PlanData => {
    const base = checkinState()
    const state = partial.state ?? 'ready'
    const emptyReason = partial.empty_reason ?? (state === 'empty' ? defaultEmptyReason() : null)
    const blocks = partial.blocks ?? (state === 'ready' ? defaultBlocks() : [])
    const commitments: PlanCommitment[] =
      partial.commitments ??
      base.commitments.map((commitment) => ({
        id: commitment.id,
        label: commitment.label,
        start_minute: commitment.start_minute,
        end_minute: commitment.end_minute,
      }))
    const fallback = partial.fallback ?? null
    const stale = partial.stale ?? false
    const generatedAt = partial.generated_at ?? (state === 'ready' ? '2026-11-28T08:00:00Z' : null)

    return {
      date: partial.date ?? base.date,
      state,
      message: partial.message ?? defaultMessage(state, emptyReason),
      empty_reason: emptyReason,
      summary: summaryFor({
        state,
        blocks,
        fallback,
        stale,
        generated_at: generatedAt,
      }),
      blocks,
      commitments,
      windows: partial.windows ?? base.windows,
      fallback,
      stale,
      generated_at: generatedAt,
      now_minute: partial.now_minute ?? 12 * 60,
      can_generate:
        partial.can_generate ??
        ((state === 'empty' && emptyReason === 'not_generated') || (state === 'ready' && stale)),
      locked: partial.locked ?? wrapupLocked,
    }
  }

  const derivedPlan = (): PlanData => {
    const base = checkinState()
    if (stop.stoppedAt !== null && stop.restedAt === null) {
      return withPlanDefaults({ state: 'stopped' })
    }
    if (!current().planning.ready) {
      return withPlanDefaults({ state: 'blocked' })
    }
    if (!base.exists) {
      return withPlanDefaults({ state: 'no_checkin' })
    }
    if (base.windows.length === 0) {
      return withPlanDefaults({ state: 'empty', empty_reason: 'no_free_windows' })
    }
    return withPlanDefaults({ state: 'empty', empty_reason: 'not_generated' })
  }

  const generatedPlanData = (): PlanData => {
    if (generatedPlan) return withPlanDefaults(generatedPlan)
    const base = checkinState()
    if (stop.stoppedAt !== null && stop.restedAt === null) {
      return withPlanDefaults({ state: 'stopped' })
    }
    if (!current().planning.ready) {
      return withPlanDefaults({ state: 'blocked' })
    }
    if (!base.exists) {
      return withPlanDefaults({ state: 'no_checkin' })
    }
    if (base.windows.length === 0) {
      return withPlanDefaults({ state: 'empty', empty_reason: 'no_free_windows' })
    }
    const blocks = defaultBlocks()
    if (blocks.length === 0) {
      return withPlanDefaults({ state: 'empty', empty_reason: 'windows_too_short' })
    }
    return withPlanDefaults({ state: 'ready', blocks })
  }

  const planState = (): PlanData => {
    if (planSeed && !planGenerated) return withPlanDefaults(planSeed)
    if (planGenerated) return withPlanDefaults(generatedPlan ?? {})
    return derivedPlan()
  }

  const wrapupState = () => {
    const plan = planState()
    const blocks = plan.blocks.map((block) => ({
      id: block.id,
      title: block.title,
      status: block.status,
      reason: null as string | null,
    }))
    const done = blocks.filter((block) => block.status === 'done').length
    const skipped = blocks.filter((block) => block.status === 'skipped').length
    const planned = blocks.filter((block) => block.status === 'planned').length
    const total = blocks.length
    return {
      date: plan.date,
      locked: wrapupLocked,
      felt_rating: wrapupFelt,
      blocks,
      done_count: done,
      skipped_count: skipped,
      planned_count: planned,
      total_count: total,
      percent_complete: total === 0 ? 0 : Math.round((done * 100) / total),
      skip_reasons: {
        too_tired: 'Too tired',
        no_time: 'No time left',
        pain_or_discomfort: 'Pain or discomfort',
        chose_rest: 'Chose to rest',
      },
    }
  }

  const emergencyContact = (): StopState['emergency_contact'] => {
    const profile = current().profile
    const phone = profile.emergency_contact_phone?.trim() ?? ''
    const digits = phone.replace(/\D/g, '')
    if (digits.length < 3) return null
    const normalized = phone.startsWith('+') ? `+${digits}` : digits
    return {
      name: profile.emergency_contact_name?.trim() || 'Emergency contact',
      relationship: profile.emergency_contact_relationship?.trim() || null,
      phone,
      tel: `tel:${normalized}`,
    }
  }

  const stopState = (): StopState => {
    const base = checkinState()
    const contact = emergencyContact()
    return {
      date: base.date,
      active: stop.stoppedAt !== null && stop.restedAt === null,
      rested: stop.restedAt !== null,
      stopped_at: stop.stoppedAt,
      rested_at: stop.restedAt,
      checkin_id: base.exists ? 'checkin-1' : null,
      red_flag_symptoms: current().rules.red_flags,
      matched: base.red_flag?.matched ?? [],
      guidance:
        base.red_flag?.guidance ??
        'Stop for today. If these symptoms are severe, or do not settle within a few minutes, seek medical help.',
      emergency_contact: contact,
      emergency_guidance: contact
        ? `Call ${contact.name} now. If you cannot reach them, call your local emergency services.`
        : 'No emergency contact is saved. Call your local emergency services number now. If you cannot, ask someone nearby to call for you.',
      notes: stop.notes,
    }
  }

  const recordStop = (symptoms: string[]) => {
    if (stop.stoppedAt === null) {
      stop.stoppedAt = '2026-11-28T09:00:00Z'
      noteCounter += 1
      stop.notes = [
        {
          id: `note-${noteCounter}`,
          note: `Reported red flags: ${symptoms.join('; ')}`,
          recorded_at: '2026-11-28T09:00:00Z',
        },
        ...stop.notes,
      ]
    }
    stop.restedAt = null
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()

    if (url.includes('/api/health')) {
      return json({ status: 'ok', version: '0.1.0', server_time: 'now' })
    }

    if (url.includes('/api/auth/me')) {
      return me
        ? json({ id: me.id, email: me.email, display_name: me.displayName })
        : json({ detail: 'Sign in to continue.' }, 401)
    }

    if (url.includes('/api/auth/account') && method === 'DELETE') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      signedIn = false
      return noContent()
    }

    if (url.includes('/api/auth/login') && method === 'POST') {
      const response = onLogin
        ? onLogin()
        : json({ detail: 'That email and password do not match.' }, 401)
      if (response.ok) signedIn = true
      return response
    }

    if (url.includes('/api/auth/signup') && method === 'POST') {
      const response = onSignup
        ? onSignup()
        : json({ detail: 'An account with that email already exists.' }, 409)
      if (response.ok) signedIn = true
      return response
    }

    if (url.includes('/api/auth/logout') && method === 'POST') {
      signedIn = false
      state = null
      checkin = null
      commitmentCounter = 0
      noteCounter = 0
      stop = { stoppedAt: null, restedAt: null, notes: [] }
      return noContent()
    }

    if (url.includes('/api/onboarding') && method === 'GET') {
      return signedIn ? json(current()) : json({ detail: 'Sign in to continue.' }, 401)
    }

    if (/\/api\/onboarding\/steps\/\d+/.test(url) && method === 'PUT') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const step = Number(url.slice(url.lastIndexOf('/') + 1))
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      const previous = current()
      const profile = { ...previous.profile, ...body }
      state = {
        ...previous,
        profile,
        completed_step: Math.max(previous.completed_step, step),
        resume_step: Math.min(Math.max(previous.completed_step, step) + 1, 4),
      }
      return json(state)
    }

    if (url.includes('/api/onboarding/consent') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const previous = current()
      const needsClearance =
        previous.rules.requires_doctor_clearance && !previous.profile.doctor_clearance
      state = {
        ...previous,
        completed_step: 4,
        resume_step: 4,
        completed: true,
        consent: {
          version: '2026-11',
          accepted: true,
          accepted_at: '2026-11-26T10:00:00Z',
        },
        planning: needsClearance
          ? {
              ready: false,
              blocked_reason: 'doctor_clearance',
              message:
                'Your doctor has not cleared you for light exercise yet. This is not an error — it is a safety step.',
            }
          : { ready: true, blocked_reason: null, message: null },
      }
      return json(state)
    }

    if (url.includes('/api/home') && method === 'GET') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const home = current()
      if (!home.consent.accepted) {
        return json({ detail: 'Accept the current safety notice to continue.' }, 403)
      }
      return json({
        display_name: me?.displayName ?? 'Ada Lovelace',
        planning: home.planning,
        rules: home.rules,
        stale_plans: 0,
        plan: planState().summary,
      })
    }

    if (url.includes('/api/profile') && method === 'PUT') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      const previous = current()
      state = { ...previous, profile: { ...previous.profile, ...body } }
      return json(state)
    }

    if (url.includes('/api/stop/rest') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      if (stop.stoppedAt === null) {
        return json({ detail: 'There is no stop to close for today.' }, 409)
      }
      stop.restedAt = stop.restedAt ?? '2026-11-28T10:00:00Z'
      return json(stopState())
    }

    if (url.includes('/api/stop/notes') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      noteCounter += 1
      stop.notes = [
        {
          id: `note-${noteCounter}`,
          note: String(body.note ?? '').trim(),
          recorded_at: '2026-11-28T09:30:00Z',
        },
        ...stop.notes,
      ]
      return json(stopState())
    }

    if (url.includes('/api/stop') && method === 'GET') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      return json(stopState())
    }

    if (url.includes('/api/stop') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const previous = checkinState()
      if (!previous.exists) {
        return json({ detail: 'Check in first so today has a record to stop.' }, 409)
      }
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      const symptoms: string[] = body.symptoms ?? []
      if (symptoms.length > 0) {
        const merged = [...previous.symptoms]
        for (const symptom of symptoms) {
          if (!merged.includes(symptom)) merged.push(symptom)
        }
        checkin = { ...previous, symptoms: merged, red_flag: stopFor(merged) }
      }
      recordStop(checkin?.symptoms ?? [])
      return json(stopState())
    }

    if (url.includes('/api/sessions/') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const match = url.match(/\/api\/sessions\/([^/]+)\/(complete|skip)/)
      const blockId = match?.[1] ?? ''
      if (match?.[2] === 'skip') {
        return json({ block_id: blockId, status: 'skipped', elapsed_seconds: null })
      }
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      return json({
        block_id: blockId,
        status: 'done',
        elapsed_seconds: Number(body.elapsed_seconds ?? 0),
      })
    }

    if (url.includes('/api/wrapup/reopen') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      wrapupLocked = false
      return json(wrapupState())
    }

    if (url.includes('/api/wrapup') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      wrapupLocked = true
      wrapupFelt = body.felt_rating ?? null
      return json(wrapupState())
    }

    if (url.includes('/api/wrapup') && method === 'GET') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      return json(wrapupState())
    }

    if (url.includes('/api/progress') && method === 'GET') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      return json({
        today: '2026-11-28',
        week_start: '2026-11-23',
        week_end: '2026-11-29',
        streak_days: 0,
        active_minutes: 0,
        completed_sessions: 0,
        skipped_sessions: 0,
        pacing_rate: 0,
        pacing_definition: 'Share of finished sessions you completed.',
        breakdown: [],
        days: [],
        has_data: false,
        insight: null,
        ...progressSeed,
      } satisfies ProgressData)
    }

    if (url.includes('/api/plan') && method === 'GET') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      return json(planState())
    }

    if (url.includes('/api/plan') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      if (onGenerate) return onGenerate()
      planGenerated = true
      return json(generatedPlanData())
    }

    if (url.includes('/api/checkin/preview') && method === 'POST') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      const previous = checkinState()
      const incoming: CommitmentInput[] = body.commitments ?? []
      return json({
        commitments: incoming.map((commitment) => ({
          id: commitment.id ?? null,
          label: commitment.label,
          start_minute: commitment.start_minute,
          end_minute: commitment.end_minute,
        })),
        windows: freeWindows(incoming, previous.day_start_minute, previous.day_end_minute),
        day_start_minute: previous.day_start_minute,
        day_end_minute: previous.day_end_minute,
        red_flag: stopFor(body.symptoms ?? []),
        red_flag_symptoms: previous.red_flag_symptoms,
      })
    }

    if (url.includes('/api/checkin') && method === 'GET') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      return json(checkinState())
    }

    if (url.includes('/api/checkin') && method === 'PUT') {
      if (!signedIn) return json({ detail: 'Sign in to continue.' }, 401)
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      const previous = checkinState()
      const incoming: CommitmentInput[] = body.commitments ?? []
      const commitments: Commitment[] = incoming.map((commitment) => {
        const existing = previous.commitments.find((item) => item.id === commitment.id)
        if (existing) {
          return {
            ...existing,
            label: commitment.label,
            start_minute: commitment.start_minute,
            end_minute: commitment.end_minute,
          }
        }
        commitmentCounter += 1
        return {
          id: `commit-${commitmentCounter}`,
          label: commitment.label,
          start_minute: commitment.start_minute,
          end_minute: commitment.end_minute,
        }
      })
      const symptoms: string[] = body.symptoms ?? []
      const redFlag = stopFor(symptoms)
      checkin = {
        ...previous,
        exists: true,
        energy: (body.energy ?? 'steady') as Energy,
        symptoms,
        notes: body.notes ?? null,
        commitments,
        windows: freeWindows(commitments, previous.day_start_minute, previous.day_end_minute),
        red_flag: redFlag,
        planning: current().planning,
      }

      if (redFlag) {
        recordStop(symptoms)
      } else {
        stop.stoppedAt = null
        stop.restedAt = null
      }

      return json(checkin)
    }

    return json({ detail: 'not found' }, 404)
  })

  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

export function signedInPayload(user: AuthUser = TEST_USER): Response {
  return json({
    user: { id: user.id, email: user.email, display_name: user.displayName },
    redirect_to: '/today',
  })
}
