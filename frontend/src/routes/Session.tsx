import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { fetchPlan } from '../api/plan'
import type { PlanBlock, PlanData } from '../api/plan'
import { completeBlock, skipBlock } from '../api/session'
import { pillButtonClasses } from '../components/buttonStyles'
import { Card, CardTitle } from '../components/Card'
import { CheckIcon, PlayIcon } from '../components/icons'

const INTENSITY_LABEL: Record<string, string> = {
  low: 'Light',
  moderate: 'Gentle',
  vigorous: 'Energetic',
}

const SAVE_FAILED = 'We could not save this session. Please try again.'

interface Step {
  title: string
  seconds: number
}

type Status = 'loading' | 'ready' | 'missing' | 'error'
type Phase = 'active' | 'finishing' | 'done' | 'skipped' | 'save_error'

interface WakeLockSentinel {
  release: () => Promise<void>
}

function stepsFor(block: PlanBlock): Step[] {
  const total = block.duration_minutes * 60
  const warm = Math.max(30, Math.round(total * 0.2))
  const cool = Math.max(30, Math.round(total * 0.2))
  const main = Math.max(30, total - warm - cool)
  return [
    { title: 'Warm up gently', seconds: warm },
    {
      title: block.linked_interest ? `Main movement: ${block.linked_interest}` : block.title,
      seconds: main,
    },
    { title: 'Cool down and breathe', seconds: cool },
  ]
}

function clock(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

/**
 * One session, followed honestly.
 *
 * The countdown is driven by a wall-clock deadline rather than by counting
 * interval ticks, so a throttled tab cannot make the timer lie. Leaving early
 * writes nothing: the block stays planned until the last step ends or the
 * person explicitly skips.
 */
export function Session() {
  const { blockId } = useParams()
  const [status, setStatus] = useState<Status>('loading')
  const [block, setBlock] = useState<PlanBlock | null>(null)
  const [plan, setPlan] = useState<PlanData | null>(null)
  const [steps, setSteps] = useState<Step[]>([])
  const [stepIndex, setStepIndex] = useState(0)
  const [remaining, setRemaining] = useState(0)
  const [running, setRunning] = useState(false)
  const [phase, setPhase] = useState<Phase>('active')
  const [completed, setCompleted] = useState(0)
  const [skipped, setSkipped] = useState(0)
  const [totalElapsed, setTotalElapsed] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)

  const stepsRef = useRef<Step[]>([])
  const indexRef = useRef(0)
  const deadlineRef = useRef<number | null>(null)
  const startedAtRef = useRef<number | null>(null)
  const accumulatedRef = useRef(0)
  const totalElapsedRef = useRef(0)
  const completedRef = useRef(0)
  const skippedRef = useRef(0)
  const runningRef = useRef(false)
  const finishRef = useRef(false)

  useEffect(() => {
    let live = true

    fetchPlan()
      .then((next) => {
        if (!live) return
        const found =
          next.state === 'ready' ? next.blocks.find((item) => item.id === blockId) : undefined
        if (!found || !found.can_start) {
          setPlan(next)
          setStatus('missing')
          return
        }
        const built = stepsFor(found)
        const first = built[0]!
        setPlan(next)
        setBlock(found)
        setSteps(built)
        stepsRef.current = built
        indexRef.current = 0
        setStepIndex(0)
        setRemaining(first.seconds)
        deadlineRef.current = Date.now() + first.seconds * 1000
        startedAtRef.current = Date.now()
        runningRef.current = true
        setRunning(true)
        setStatus('ready')
      })
      .catch(() => {
        if (live) setStatus('error')
      })

    return () => {
      live = false
    }
  }, [blockId])

  const finish = useCallback(
    async (kind: 'complete' | 'skip', elapsed: number) => {
      if (finishRef.current || !blockId) return
      finishRef.current = true
      runningRef.current = false
      deadlineRef.current = null
      startedAtRef.current = null
      setRunning(false)
      setPhase('finishing')
      setSaveError(null)

      const outcome = kind === 'complete' || completedRef.current > 0 ? 'complete' : 'skip'
      try {
        if (outcome === 'complete') {
          await completeBlock(blockId, elapsed)
          setPhase('done')
        } else {
          await skipBlock(blockId)
          setPhase('skipped')
        }
      } catch {
        finishRef.current = false
        setSaveError(SAVE_FAILED)
        setPhase('save_error')
      }
    },
    [blockId],
  )

  const advance = useCallback(
    (kind: 'complete' | 'skip') => {
      const current = stepsRef.current[indexRef.current]
      if (!current) return

      const now = Date.now()
      const live =
        runningRef.current && startedAtRef.current !== null
          ? (now - startedAtRef.current) / 1000
          : 0
      const elapsed = Math.min(current.seconds, accumulatedRef.current + live)
      totalElapsedRef.current += elapsed
      accumulatedRef.current = 0
      startedAtRef.current = null
      deadlineRef.current = null

      if (kind === 'complete') {
        completedRef.current += 1
        setCompleted(completedRef.current)
      } else {
        skippedRef.current += 1
        setSkipped(skippedRef.current)
      }

      const next = indexRef.current + 1
      if (next < stepsRef.current.length) {
        indexRef.current = next
        setStepIndex(next)
        const seconds = stepsRef.current[next]?.seconds ?? 0
        setRemaining(seconds)
        if (runningRef.current) {
          startedAtRef.current = Date.now()
          deadlineRef.current = Date.now() + seconds * 1000
        }
        return
      }

      setRemaining(0)
      setTotalElapsed(totalElapsedRef.current)
      const outcome = kind === 'complete' || completedRef.current > 0 ? 'complete' : 'skip'
      void finish(outcome, totalElapsedRef.current)
    },
    [finish],
  )

  const advanceRef = useRef(advance)
  useEffect(() => {
    advanceRef.current = advance
  }, [advance])

  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const deadline = deadlineRef.current
      if (deadline === null) return
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(left)
      if (left <= 0) advanceRef.current('complete')
    }, 250)
    return () => window.clearInterval(id)
  }, [running])

  useEffect(() => {
    if (!running) return
    const wakeLock = (
      navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> }
      }
    ).wakeLock
    if (!wakeLock) return

    let sentinel: WakeLockSentinel | null = null
    let cancelled = false
    wakeLock
      .request('screen')
      .then((held) => {
        if (cancelled) {
          void held.release().catch(() => undefined)
        } else {
          sentinel = held
        }
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
      if (sentinel) void sentinel.release().catch(() => undefined)
    }
  }, [running])

  const pause = () => {
    if (!runningRef.current) return
    const now = Date.now()
    if (startedAtRef.current !== null) {
      accumulatedRef.current += (now - startedAtRef.current) / 1000
    }
    if (deadlineRef.current !== null) {
      setRemaining(Math.max(0, Math.ceil((deadlineRef.current - now) / 1000)))
    }
    startedAtRef.current = null
    deadlineRef.current = null
    runningRef.current = false
    setRunning(false)
  }

  const resume = () => {
    if (runningRef.current || phase !== 'active') return
    startedAtRef.current = Date.now()
    deadlineRef.current = Date.now() + remaining * 1000
    runningRef.current = true
    setRunning(true)
  }

  const current = steps[stepIndex]
  const minuteLabel = Math.ceil(remaining / 60)
  const announcement =
    phase === 'active' && current
      ? `Step ${stepIndex + 1} of ${steps.length}: ${current.title}. ${minuteLabel} minute${
          minuteLabel === 1 ? '' : 's'
        } left.${running ? '' : ' Paused.'}`
      : ''

  return (
    <div className="flex flex-col gap-4 py-3">
      <p className="text-label-md text-accent-strong">Session</p>
      <h1 className="text-display-mobile">{block?.title ?? 'Your session'}</h1>

      <p className="sr-only" role="status">
        {announcement}
      </p>

      {status === 'loading' ? (
        <p className="py-4 text-body-md text-muted" role="status">
          Getting your session ready…
        </p>
      ) : null}

      {status === 'error' ? (
        <Card tone="apricot">
          <p className="text-body-md text-muted" role="alert">
            We could not load this session. Check your connection and try again.
          </p>
          <Link
            to="/plan"
            className={pillButtonClasses({ variant: 'secondary', className: 'mt-3' })}
          >
            Back to the timeline
          </Link>
        </Card>
      ) : null}

      {status === 'missing' ? (
        <Card tone="apricot">
          <CardTitle>This session is no longer available</CardTitle>
          <p className="text-body-md text-muted">
            {plan?.state === 'stopped'
              ? plan.message
              : 'It may already be finished, or the plan changed since this page was opened.'}
          </p>
          <Link
            to="/plan"
            className={pillButtonClasses({ variant: 'secondary', className: 'mt-3' })}
          >
            Back to the timeline
          </Link>
        </Card>
      ) : null}

      {status === 'ready' && block ? (
        <>
          {phase === 'done' || phase === 'skipped' ? (
            <Card tone={phase === 'done' ? 'mint' : 'lavender-soft'}>
              <div className="flex items-start gap-3">
                <span className="mt-0.5 shrink-0 text-success-ink">
                  <CheckIcon width={22} height={22} aria-hidden="true" />
                </span>
                <div className="flex flex-col gap-1">
                  <CardTitle>{phase === 'done' ? 'Session complete' : 'Session skipped'}</CardTitle>
                  <p className="text-body-md text-muted">
                    {phase === 'done'
                      ? `You moved for ${clock(totalElapsed)}. That counts.`
                      : 'No session was recorded as done. The rest of your day is unchanged.'}
                  </p>
                </div>
              </div>
              <Link
                to="/plan"
                className={pillButtonClasses({
                  variant: 'secondary',
                  fullWidth: true,
                  className: 'mt-3',
                })}
              >
                Back to the timeline
              </Link>
            </Card>
          ) : (
            <>
              <Card tone="lavender">
                <p className="text-label-sm uppercase tracking-wide text-accent-strong">
                  Step {stepIndex + 1} of {steps.length} •{' '}
                  {INTENSITY_LABEL[block.intensity] ?? block.intensity}
                </p>
                <p className="text-display-mobile tabular-nums text-ink">{clock(remaining)}</p>
                <CardTitle>{current?.title}</CardTitle>
                <p className="text-body-sm text-muted">
                  {completed} complete{skipped > 0 ? ` • ${skipped} skipped` : ''}
                </p>
              </Card>

              {phase === 'save_error' ? (
                <Card tone="apricot">
                  <p className="text-body-md text-muted" role="alert">
                    {saveError}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPhase('active')
                      finishRef.current = false
                      void finish(
                        completedRef.current > 0 ? 'complete' : 'skip',
                        totalElapsedRef.current,
                      )
                    }}
                    className={pillButtonClasses({ variant: 'secondary', className: 'mt-3' })}
                  >
                    Try again
                  </button>
                </Card>
              ) : null}

              <div className="flex flex-col gap-2">
                {phase === 'finishing' ? (
                  <p className="text-body-md text-muted" role="status">
                    Saving your session…
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={running ? pause : resume}
                      className={pillButtonClasses({ fullWidth: true })}
                    >
                      <PlayIcon width={16} height={16} aria-hidden="true" />
                      {running ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      onClick={() => advance('skip')}
                      className={pillButtonClasses({ variant: 'secondary', fullWidth: true })}
                    >
                      Skip this step
                    </button>
                  </>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <Link
                  to="/stop"
                  className={pillButtonClasses({ variant: 'danger', fullWidth: true })}
                >
                  I need to stop
                </Link>
                <Link
                  to="/plan"
                  className="inline-flex min-h-12 items-center justify-center text-label-lg text-muted no-underline"
                >
                  Exit without saving
                </Link>
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  )
}
