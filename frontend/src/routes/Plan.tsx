import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { fetchPlan, generatePlan } from '../api/plan'
import { readPlanCache, savePlanCache } from '../api/planCache'
import type { PlanBlock, PlanCommitment, PlanData, ReplanReason } from '../api/plan'
import { pillButtonClasses } from '../components/buttonStyles'
import { Card, CardTitle } from '../components/Card'
import { AlertTriangleIcon, ClockIcon, PlayIcon } from '../components/icons'
import { formatTime } from '../onboarding/time'

const INTENSITY_LABEL: Record<string, string> = {
  low: 'Light',
  moderate: 'Gentle',
  vigorous: 'Energetic',
}

const GENERATION_FAILED = 'We could not build your plan just now. Please try again.'

type TimelineItem =
  | { kind: 'block'; block: PlanBlock; start: number; end: number }
  | { kind: 'commitment'; commitment: PlanCommitment; start: number; end: number }

function formatDay(value: string): string {
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return value
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(new Date(year, month - 1, day))
}

function timelineFor(plan: PlanData): TimelineItem[] {
  const items: TimelineItem[] = [
    ...plan.commitments.map((commitment): TimelineItem => ({
      kind: 'commitment',
      commitment,
      start: commitment.start_minute,
      end: commitment.end_minute,
    })),
    ...plan.blocks.map((block): TimelineItem => ({
      kind: 'block',
      block,
      start: block.start_minute,
      end: block.end_minute,
    })),
  ]

  return items.sort((left, right) => {
    if (left.start !== right.start) return left.start - right.start
    // A fixed commitment is context for the session beside it, so it comes first.
    if (left.kind !== right.kind) return left.kind === 'commitment' ? -1 : 1
    return left.end - right.end
  })
}

function formatSavedAt(value: string): string {
  const saved = new Date(value)
  if (Number.isNaN(saved.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(saved)
}

function blockStatus(block: PlanBlock): { label: string; tone: string } | null {
  if (block.status === 'done') {
    return { label: 'Done', tone: 'bg-mint text-ink' }
  }
  if (block.status === 'skipped') {
    return { label: 'Skipped', tone: 'bg-lavender-soft text-muted' }
  }
  if (!block.can_start) {
    return { label: 'Time passed', tone: 'bg-lavender-soft text-muted' }
  }
  return null
}

export function Plan() {
  const navigate = useNavigate()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [plan, setPlan] = useState<PlanData | null>(null)
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [offline, setOffline] = useState(false)
  const [cachedAt, setCachedAt] = useState<string | null>(null)

  useEffect(() => {
    let live = true

    fetchPlan()
      .then((next) => {
        if (!live) return
        savePlanCache(next)
        setPlan(next)
        setOffline(false)
        setCachedAt(null)
        setStatus('ready')
      })
      .catch(() => {
        if (!live) return
        const cached = readPlanCache()
        if (cached) {
          setPlan(cached.plan)
          setCachedAt(cached.savedAt)
          setOffline(true)
          setStatus('ready')
          return
        }
        setStatus('error')
      })

    return () => {
      live = false
    }
  }, [reloadKey])

  const applyPlan = (next: PlanData) => {
    savePlanCache(next)
    setPlan(next)
    setOffline(false)
    setCachedAt(null)
  }

  const buildPlan = async () => {
    setGenerating(true)
    setGenerateError(null)
    try {
      applyPlan(await generatePlan())
    } catch {
      setGenerateError(GENERATION_FAILED)
    } finally {
      setGenerating(false)
    }
  }

  const replan = async (reason: ReplanReason) => {
    setGenerating(true)
    setGenerateError(null)
    try {
      applyPlan(await generatePlan(undefined, reason))
    } catch {
      setGenerateError(GENERATION_FAILED)
    } finally {
      setGenerating(false)
    }
  }

  const readOnly = offline

  return (
    <div className="flex flex-col gap-4 py-3">
      <p className="text-label-md text-accent-strong">Plan</p>
      <h1 className="text-display-mobile">{offline ? 'Saved plan' : "Today's timeline"}</h1>

      {status === 'loading' ? (
        <p className="py-4 text-body-md text-muted" role="status">
          Reading your timeline…
        </p>
      ) : null}

      {status === 'error' ? (
        <Card tone="apricot">
          <div className="flex flex-col items-start gap-3">
            <p className="text-body-md text-muted" role="alert">
              We could not load today&apos;s timeline. Check your connection and try again.
            </p>
            <button
              type="button"
              onClick={() => {
                setStatus('loading')
                setReloadKey((value) => value + 1)
              }}
              className={pillButtonClasses()}
            >
              Try again
            </button>
          </div>
        </Card>
      ) : null}

      {status === 'ready' && plan ? (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-label-sm uppercase tracking-wide text-muted">
              {formatDay(plan.date)}
            </p>
            {plan.state === 'ready' ? (
              <p className="text-body-md text-muted">
                {plan.summary.block_count === 1
                  ? '1 gentle session'
                  : `${plan.summary.block_count} gentle sessions`}{' '}
                • {plan.summary.total_minutes} min total
              </p>
            ) : null}
          </div>

          {offline ? (
            <Card tone="apricot">
              <CardTitle>Offline copy</CardTitle>
              <p className="text-body-md text-muted" role="status">
                {cachedAt
                  ? `This is the plan saved on this device on ${formatSavedAt(cachedAt)}.`
                  : 'This is a plan saved on this device.'}{' '}
                It is a saved copy, not today&apos;s current plan. Reconnect to refresh it, and
                actions stay off until then.
              </p>
            </Card>
          ) : null}

          {!offline && plan.fallback ? (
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

          {!offline && plan.stale ? (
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

          {!offline && plan.state === 'no_checkin' ? (
            <Card tone="lavender-soft">
              <CardTitle>Check in first</CardTitle>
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

          {!offline && plan.state === 'blocked' ? (
            <Card tone="apricot">
              <CardTitle>Planning is paused</CardTitle>
              <p className="text-body-md text-muted">{plan.message}</p>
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

          {!offline && plan.state === 'stopped' ? (
            <Card tone="blush">
              <CardTitle>Rest is the plan today</CardTitle>
              <p className="text-body-md text-muted">{plan.message}</p>
            </Card>
          ) : null}

          {!offline && plan.state === 'empty' ? (
            <Card tone={plan.empty_reason === 'not_generated' ? 'lavender-soft' : 'apricot'}>
              <CardTitle>
                {plan.empty_reason === 'not_generated'
                  ? 'No plan yet'
                  : 'No free time for a session'}
              </CardTitle>
              <p className="text-body-md text-muted">{plan.message}</p>

              {plan.empty_reason === 'not_generated' ? (
                generating ? (
                  <p className="mt-3 text-body-md text-muted" role="status">
                    Building your plan…
                  </p>
                ) : (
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
                )
              ) : (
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
              )}

              {generateError ? (
                <p className="mt-2 text-body-sm text-danger-ink" role="alert">
                  {generateError}
                </p>
              ) : null}
            </Card>
          ) : null}

          {!offline && plan.state === 'complete' ? (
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
                Open the evening wrap-up
              </Link>
            </Card>
          ) : null}

          {!offline && plan.state === 'ready' && plan.locked ? (
            <Card tone="mint">
              <CardTitle>Today is wrapped up</CardTitle>
              <p className="text-body-md text-muted">
                The day is locked. Reopen it from the wrap-up if something changed.
              </p>
              <Link
                to="/wrapup"
                className={pillButtonClasses({
                  variant: 'secondary',
                  fullWidth: true,
                  className: 'mt-3',
                })}
              >
                Open the evening wrap-up
              </Link>
            </Card>
          ) : null}

          {!offline && plan.state === 'ready' && !plan.locked ? (
            <Card tone="lavender-soft">
              <CardTitle>Re-plan the rest of today</CardTitle>
              <p className="text-body-md text-muted">
                Only unfinished sessions change. Completed sessions stay exactly as they are.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => void replan('energy_dropped')}
                  disabled={generating}
                  className={pillButtonClasses({ variant: 'secondary', fullWidth: true })}
                >
                  Energy dropped
                </button>
                <button
                  type="button"
                  onClick={() => void replan('five_minutes')}
                  disabled={generating}
                  className={pillButtonClasses({ variant: 'secondary', fullWidth: true })}
                >
                  Only 5 minutes left
                </button>
                <button
                  type="button"
                  onClick={() => void replan('shift_ran_late')}
                  disabled={generating}
                  className={pillButtonClasses({ variant: 'secondary', fullWidth: true })}
                >
                  Shift ran late
                </button>
                <Link
                  to="/checkin"
                  className={pillButtonClasses({ variant: 'ghost', fullWidth: true })}
                >
                  Update today&apos;s commitments
                </Link>
                <Link
                  to="/wrapup"
                  className={pillButtonClasses({ variant: 'ghost', fullWidth: true })}
                >
                  Evening wrap-up
                </Link>
              </div>
              {generateError ? (
                <p className="mt-2 text-body-sm text-danger-ink" role="alert">
                  {generateError}
                </p>
              ) : null}
            </Card>
          ) : null}

          {plan.state === 'ready' || plan.state === 'complete' ? (
            <ol className="flex flex-col gap-3">
              {timelineFor(plan).map((item) =>
                item.kind === 'commitment' ? (
                  <li key={`commitment-${item.commitment.id}`}>
                    <div className="rounded-lg bg-lavender-soft p-4">
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-pill bg-surface text-accent-strong"
                        >
                          <ClockIcon width={18} height={18} />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <p className="text-label-sm uppercase tracking-wide text-muted">
                            Fixed commitment • {formatTime(item.commitment.start_minute)} –{' '}
                            {formatTime(item.commitment.end_minute)}
                          </p>
                          <p className="text-label-lg text-ink">{item.commitment.label}</p>
                          <p className="text-body-sm text-muted">
                            Part of your day. No session is scheduled here.
                          </p>
                        </div>
                      </div>
                    </div>
                  </li>
                ) : (
                  <li key={`block-${item.block.id}`}>
                    <div className="rounded-lg bg-surface p-4 shadow-card">
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-pill bg-lavender-soft text-accent-strong"
                        >
                          <PlayIcon width={18} height={18} />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <p className="text-label-sm uppercase tracking-wide text-muted">
                            {formatTime(item.block.start_minute)} •{' '}
                            {INTENSITY_LABEL[item.block.intensity] ?? item.block.intensity} •{' '}
                            {item.block.duration_minutes} min
                          </p>
                          <p className="text-headline-sm text-ink">{item.block.title}</p>
                          {item.block.linked_interest ? (
                            <p className="text-body-sm text-accent-strong">
                              Paired with: {item.block.linked_interest}
                            </p>
                          ) : null}

                          {blockStatus(item.block) ? (
                            <span
                              className={`mt-1 inline-flex w-fit rounded-pill px-3 py-1 text-label-sm ${blockStatus(item.block)?.tone}`}
                            >
                              {blockStatus(item.block)?.label}
                            </span>
                          ) : readOnly ? (
                            <span className="mt-1 inline-flex w-fit rounded-pill bg-lavender-soft px-3 py-1 text-label-sm text-muted">
                              Saved copy
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => navigate(`/session/${item.block.id}`)}
                              className={pillButtonClasses({
                                variant: 'secondary',
                                className: 'mt-2',
                              })}
                            >
                              <PlayIcon width={16} height={16} aria-hidden="true" />
                              Start
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                ),
              )}
            </ol>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
