import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { fetchPlan, generatePlan } from '../api/plan'
import type { PlanBlock, PlanData } from '../api/plan'
import { pillButtonClasses } from '../components/buttonStyles'
import { Card, CardTitle } from '../components/Card'
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  SparkleIcon,
} from '../components/icons'
import { cn } from '../lib/cn'
import { useOnboarding } from '../onboarding/context'
import { formatTime } from '../onboarding/time'

const GENERATION_FAILED = 'We could not build your plan just now. Please try again.'

const INTENSITY_LABEL: Record<string, string> = {
  low: 'Light',
  moderate: 'Gentle',
  vigorous: 'Energetic',
}

const INTENSITY_TONE: Record<string, string> = {
  low: 'bg-mint-soft text-success-ink',
  moderate: 'bg-lavender-soft text-accent-strong',
  vigorous: 'bg-apricot-soft text-warning-ink',
}

const STATUS_TONE: Record<string, string> = {
  done: 'bg-mint-soft text-success-ink',
  skipped: 'bg-canvas-sunken text-muted',
}

function sessionLabel(count: number): string {
  return count === 1 ? '1 short session today' : `${count} short sessions today`
}

function statusLabel(block: PlanBlock): string | null {
  if (block.status === 'done') return 'Done'
  if (block.status === 'skipped') return 'Skipped'
  return null
}

/**
 * Home: the persisted plan, or an honest state explaining why there is none.
 *
 * A plan is built on mount only when the server says one has never been built.
 * Everything else — no check-in, no clearance, a stop, no free time — is a
 * state with its own copy, and none of them call a provider.
 */
export function Today() {
  const { data } = useOnboarding()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [plan, setPlan] = useState<PlanData | null>(null)
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const autoStarted = useRef(false)

  useEffect(() => {
    let live = true

    fetchPlan()
      .then((next) => {
        if (!live) return
        setPlan(next)
        setStatus('ready')
      })
      .catch(() => {
        if (live) setStatus('error')
      })

    return () => {
      live = false
    }
  }, [reloadKey])

  const buildPlan = useCallback(async () => {
    setGenerating(true)
    setGenerateError(null)
    try {
      setPlan(await generatePlan())
    } catch {
      setGenerateError(GENERATION_FAILED)
    } finally {
      setGenerating(false)
    }
  }, [])

  useEffect(() => {
    if (status !== 'ready' || !plan) return
    if (plan.state !== 'empty' || plan.empty_reason !== 'not_generated') return
    if (autoStarted.current) return

    autoStarted.current = true
    void buildPlan()
  }, [status, plan, buildPlan])

  const retryLoad = () => {
    autoStarted.current = false
    setStatus('loading')
    setReloadKey((value) => value + 1)
  }

  const blocked = plan?.state === 'blocked' || data?.planning.blocked_reason === 'doctor_clearance'

  return (
    <div className="flex flex-col gap-4 py-3">
      <p className="text-label-md text-accent-strong">Today</p>
      <h1 className="text-display-mobile">Your day, at your pace</h1>

      {status === 'loading' ? (
        <p className="py-4 text-body-md text-muted" role="status">
          Checking today&apos;s plan…
        </p>
      ) : null}

      {status === 'error' ? (
        <Card tone="apricot">
          <div className="flex flex-col items-start gap-3">
            <p className="text-body-md text-muted" role="alert">
              We could not load today&apos;s plan. Check your connection and try again.
            </p>
            <button type="button" onClick={retryLoad} className={pillButtonClasses()}>
              Try again
            </button>
          </div>
        </Card>
      ) : null}

      {status === 'ready' && plan ? (
        <>
          {blocked ? (
            <Card tone="apricot">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 shrink-0 text-warning-ink">
                  <AlertTriangleIcon width={22} height={22} aria-hidden="true" />
                </span>
                <div className="flex flex-col gap-1">
                  <CardTitle>We need your doctor&apos;s clearance first</CardTitle>
                  <p className="text-body-md text-muted">
                    {plan.message ?? data?.planning.message}
                  </p>
                </div>
              </div>
              <Link
                to="/onboarding/health"
                className={pillButtonClasses({
                  variant: 'secondary',
                  fullWidth: true,
                  className: 'mt-3',
                })}
              >
                Update your health answers
              </Link>
            </Card>
          ) : null}

          {plan.state === 'no_checkin' ? (
            <Card tone="lavender-soft">
              <CardTitle>Start with a morning check-in</CardTitle>
              <p className="text-body-md text-muted">{plan.message}</p>
              <Link
                to="/checkin"
                className={pillButtonClasses({
                  variant: 'secondary',
                  fullWidth: true,
                  className: 'mt-3',
                })}
              >
                Morning check-in
              </Link>
            </Card>
          ) : null}

          {plan.state === 'stopped' ? (
            <Card tone="blush">
              <CardTitle>Rest is the plan today</CardTitle>
              <p className="text-body-md text-muted">{plan.message}</p>
            </Card>
          ) : null}

          {plan.state === 'empty' ? (
            <>
              {plan.empty_reason === 'not_generated' ? (
                generating ? (
                  <Card tone="lavender">
                    <p className="text-label-md text-accent-strong" role="status">
                      Building your plan…
                    </p>
                    <p className="text-body-md text-muted">
                      Shaping a few gentle sessions around your free time.
                    </p>
                  </Card>
                ) : generateError ? (
                  <Card tone="apricot">
                    <div className="flex flex-col items-start gap-3">
                      <p className="text-body-md text-muted" role="alert">
                        {generateError}
                      </p>
                      <button
                        type="button"
                        onClick={() => void buildPlan()}
                        className={pillButtonClasses()}
                      >
                        Try again
                      </button>
                    </div>
                  </Card>
                ) : (
                  <Card tone="lavender-soft">
                    <CardTitle>Your plan is ready to build</CardTitle>
                    <p className="text-body-md text-muted">{plan.message}</p>
                    <button
                      type="button"
                      onClick={() => void buildPlan()}
                      className={pillButtonClasses({
                        variant: 'secondary',
                        fullWidth: true,
                        className: 'mt-3',
                      })}
                    >
                      Build today&apos;s plan
                    </button>
                  </Card>
                )
              ) : (
                <Card tone="apricot">
                  <CardTitle>No free time for a session</CardTitle>
                  <p className="text-body-md text-muted">{plan.message}</p>
                  <Link
                    to="/checkin"
                    className={pillButtonClasses({
                      variant: 'secondary',
                      fullWidth: true,
                      className: 'mt-3',
                    })}
                  >
                    Adjust today&apos;s commitments
                  </Link>
                </Card>
              )}
            </>
          ) : null}

          {plan.state === 'complete' ? (
            <Card tone="mint">
              <CardTitle>Day complete</CardTitle>
              <p className="text-body-md text-muted">{plan.message}</p>
              <Link
                to="/wrapup"
                className={pillButtonClasses({
                  variant: 'secondary',
                  fullWidth: true,
                  className: 'mt-3',
                })}
              >
                Evening wrap-up
              </Link>
            </Card>
          ) : null}

          {plan.state === 'ready' || plan.state === 'complete' ? (
            <>
              <Card tone="lavender">
                <p className="text-label-md text-accent-strong">Today&apos;s focus</p>
                <CardTitle>
                  {sessionLabel(plan.summary.block_count)} • {plan.summary.total_minutes} min total
                </CardTitle>
                {plan.summary.completed_count > 0 ? (
                  <p className="inline-flex items-center gap-2 text-body-sm text-muted">
                    <CheckIcon width={16} height={16} aria-hidden="true" />
                    {plan.summary.completed_count} done, {plan.summary.remaining_count} to go
                  </p>
                ) : (
                  <p className="text-body-sm text-muted">
                    Small, gentle blocks you can fit around the rest of the day.
                  </p>
                )}
              </Card>

              {plan.fallback ? (
                <Card tone="sky">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 shrink-0 text-accent-strong">
                      <AlertTriangleIcon width={20} height={20} aria-hidden="true" />
                    </span>
                    <div className="flex flex-col gap-1">
                      <CardTitle>A simpler plan today</CardTitle>
                      <p className="text-body-md text-muted">{plan.fallback.message}</p>
                    </div>
                  </div>
                </Card>
              ) : null}

              {plan.stale ? (
                <Card tone="apricot">
                  <p className="text-body-md text-muted" role="status">
                    {plan.message}
                  </p>
                  {plan.can_generate ? (
                    <button
                      type="button"
                      onClick={() => void buildPlan()}
                      disabled={generating}
                      className={pillButtonClasses({
                        variant: 'secondary',
                        fullWidth: true,
                        className: 'mt-3',
                      })}
                    >
                      {generating ? 'Building a fresh plan…' : 'Build a fresh plan'}
                    </button>
                  ) : null}
                </Card>
              ) : null}

              <section className="flex flex-col gap-3" aria-labelledby="plan-heading">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="plan-heading" className="text-headline-sm">
                    Your plan
                  </h2>
                  <Link
                    to="/plan"
                    className="inline-flex items-center gap-1 text-label-md text-accent-strong"
                  >
                    Full timeline
                    <ChevronRightIcon width={16} height={16} aria-hidden="true" />
                  </Link>
                </div>

                <ul className="flex flex-col gap-2">
                  {plan.blocks.map((block) => {
                    const status = statusLabel(block)
                    return (
                      <li
                        key={block.id}
                        className="flex flex-col gap-3 rounded-lg bg-surface p-4 shadow-card"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  'inline-flex items-center rounded-pill px-2.5 py-1 text-label-sm font-semibold',
                                  INTENSITY_TONE[block.intensity] ?? 'bg-lavender-soft text-ink',
                                )}
                              >
                                {INTENSITY_LABEL[block.intensity] ?? block.intensity}
                              </span>
                              <span className="text-label-sm text-muted">
                                {block.duration_minutes} min
                              </span>
                            </div>
                            <p className="text-headline-sm text-ink">{block.title}</p>
                          </div>
                          {status ? (
                            <span
                              className={cn(
                                'inline-flex shrink-0 items-center gap-1 rounded-pill px-2.5 py-1 text-label-sm font-semibold',
                                STATUS_TONE[block.status] ?? 'bg-canvas-sunken text-muted',
                              )}
                            >
                              {block.status === 'done' ? (
                                <CheckIcon width={13} height={13} aria-hidden="true" />
                              ) : null}
                              {status}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted">
                          <span className="inline-flex items-center gap-1.5">
                            <ClockIcon width={15} height={15} aria-hidden="true" />
                            {formatTime(block.start_minute)} – {formatTime(block.end_minute)}
                          </span>
                          {block.linked_interest ? (
                            <span className="inline-flex items-center gap-1.5 text-accent-strong">
                              <SparkleIcon width={15} height={15} aria-hidden="true" />
                              Paired with {block.linked_interest}
                            </span>
                          ) : null}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
            </>
          ) : null}
        </>
      ) : null}

      {plan && plan.state !== 'no_checkin' ? (
        <p className="text-center text-body-sm text-muted">
          {plan.state === 'complete'
            ? "Today's check-in is saved. The day is wrapped up."
            : plan.state === 'stopped'
              ? "Today's check-in is saved. Rest is the plan."
              : "Today's check-in is saved."}
        </p>
      ) : null}
    </div>
  )
}
