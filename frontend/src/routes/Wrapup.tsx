import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { fetchWrapup, reopenDay, saveWrapup } from '../api/wrapup'
import type { FeltRating, OutcomeInput, WrapupData } from '../api/wrapup'
import { pillButtonClasses } from '../components/buttonStyles'
import { Card, CardTitle } from '../components/Card'

const FELT_OPTIONS: { value: FeltRating; label: string }[] = [
  { value: 'too_draining', label: 'Too draining' },
  { value: 'just_right', label: 'Just right' },
  { value: 'had_energy', label: 'Had energy left' },
]

const FELT_LABEL: Record<FeltRating, string> = {
  too_draining: 'Too draining',
  just_right: 'Just right',
  had_energy: 'Had energy left',
}

const SAVE_FAILED = 'We could not save the wrap-up just now. Please try again.'

function formatDay(value: string): string {
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return value
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(new Date(year, month - 1, day))
}

export function Wrapup() {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [data, setData] = useState<WrapupData | null>(null)
  const [outcomes, setOutcomes] = useState<Record<string, OutcomeInput>>({})
  const [felt, setFelt] = useState<FeltRating>('just_right')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let live = true

    fetchWrapup()
      .then((next) => {
        if (!live) return
        setData(next)
        setFelt(next.felt_rating ?? 'just_right')
        setOutcomes(
          Object.fromEntries(
            next.blocks
              .filter((block) => block.status === 'planned')
              .map((block) => [
                block.id,
                { block_id: block.id, outcome: 'skipped', reason: 'chose_rest' },
              ]),
          ),
        )
        setStatus('ready')
      })
      .catch(() => {
        if (live) setStatus('error')
      })

    return () => {
      live = false
    }
  }, [reloadKey])

  const setOutcome = (blockId: string, outcome: 'done' | 'skipped') => {
    setOutcomes((current) => ({
      ...current,
      [blockId]: {
        block_id: blockId,
        outcome,
        reason: outcome === 'skipped' ? (current[blockId]?.reason ?? 'chose_rest') : undefined,
      },
    }))
  }

  const setReason = (blockId: string, reason: string) => {
    setOutcomes((current) => ({
      ...current,
      [blockId]: { block_id: blockId, outcome: 'skipped', reason },
    }))
  }

  const submit = async () => {
    setSaving(true)
    setSaveError(null)
    try {
      setData(await saveWrapup(Object.values(outcomes), felt))
    } catch {
      setSaveError(SAVE_FAILED)
    } finally {
      setSaving(false)
    }
  }

  const reopen = async () => {
    setSaving(true)
    setSaveError(null)
    try {
      setData(await reopenDay())
      setReloadKey((value) => value + 1)
    } catch {
      setSaveError(SAVE_FAILED)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 py-3">
      <p className="text-label-md text-accent-strong">Wrap-up</p>
      <h1 className="text-display-mobile">Close the day, kindly</h1>

      {status === 'loading' ? (
        <p className="py-4 text-body-md text-muted" role="status">
          Reading today&apos;s record…
        </p>
      ) : null}

      {status === 'error' ? (
        <Card tone="apricot">
          <p className="text-body-md text-muted" role="alert">
            We could not load the wrap-up. Check your connection and try again.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatus('loading')
              setReloadKey((value) => value + 1)
            }}
            className={pillButtonClasses({ className: 'mt-3' })}
          >
            Try again
          </button>
        </Card>
      ) : null}

      {status === 'ready' && data ? (
        <>
          <p className="text-label-sm uppercase tracking-wide text-muted">{formatDay(data.date)}</p>

          <Card tone={data.locked ? 'mint' : 'lavender'}>
            <p className="text-label-md text-accent-strong">
              {data.done_count} of {data.total_count} sessions complete • {data.percent_complete}%
            </p>
            <CardTitle>{data.locked ? 'Today is wrapped up' : 'How did today feel?'}</CardTitle>
            <p className="text-body-md text-muted">
              {data.locked
                ? data.felt_rating
                  ? `You rated today: ${FELT_LABEL[data.felt_rating]}.`
                  : 'The day is closed and the record is locked.'
                : 'Skipping is part of the plan. Nothing here is a failure.'}
            </p>
          </Card>

          {saveError ? (
            <Card tone="apricot">
              <p className="text-body-md text-muted" role="alert">
                {saveError}
              </p>
            </Card>
          ) : null}

          <section className="flex flex-col gap-3" aria-labelledby="wrapup-blocks">
            <h2 id="wrapup-blocks" className="text-headline-sm">
              Sessions
            </h2>
            <ul className="flex flex-col gap-2">
              {data.blocks.map((block) => {
                const planned = block.status === 'planned' && !data.locked
                const choice = outcomes[block.id]
                return (
                  <li key={block.id} className="rounded-lg bg-surface p-4 shadow-card">
                    <div className="flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-label-lg text-ink">{block.title}</p>
                        <span className="shrink-0 rounded-pill bg-lavender-soft px-3 py-1 text-label-sm text-accent-strong">
                          {block.status === 'done'
                            ? 'Done'
                            : block.status === 'skipped'
                              ? 'Skipped'
                              : 'Planned'}
                        </span>
                      </div>

                      {planned ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setOutcome(block.id, 'done')}
                              aria-pressed={choice?.outcome === 'done'}
                              className={pillButtonClasses({
                                variant: choice?.outcome === 'done' ? 'primary' : 'secondary',
                                className: 'flex-1',
                              })}
                            >
                              Done
                            </button>
                            <button
                              type="button"
                              onClick={() => setOutcome(block.id, 'skipped')}
                              aria-pressed={choice?.outcome === 'skipped'}
                              className={pillButtonClasses({
                                variant: choice?.outcome === 'skipped' ? 'primary' : 'secondary',
                                className: 'flex-1',
                              })}
                            >
                              Skip
                            </button>
                          </div>
                          {choice?.outcome === 'skipped' ? (
                            <label className="flex flex-col gap-1 text-label-md text-muted">
                              Reason
                              <select
                                value={choice.reason ?? 'chose_rest'}
                                onChange={(event) => setReason(block.id, event.target.value)}
                                className="min-h-12 rounded-lg border border-lavender-soft bg-surface px-3 text-body-md text-ink"
                              >
                                {Object.entries(data.skip_reasons).map(([value, label]) => (
                                  <option key={value} value={value}>
                                    {label}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : null}
                        </div>
                      ) : block.status === 'skipped' && block.reason ? (
                        <p className="text-body-sm text-muted">
                          {data.skip_reasons[block.reason] ?? block.reason}
                        </p>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>

          {data.locked ? (
            <button
              type="button"
              onClick={() => void reopen()}
              disabled={saving}
              className={pillButtonClasses({ variant: 'secondary', fullWidth: true })}
            >
              {saving ? 'Reopening…' : 'Reopen today'}
            </button>
          ) : (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="text-headline-sm">How did today feel?</legend>
                {FELT_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="flex min-h-12 items-center gap-3 rounded-lg bg-surface px-4 shadow-card"
                  >
                    <input
                      type="radio"
                      name="felt"
                      value={option.value}
                      checked={felt === option.value}
                      onChange={() => setFelt(option.value)}
                    />
                    <span className="text-body-md text-ink">{option.label}</span>
                  </label>
                ))}
              </fieldset>

              <button
                type="button"
                onClick={() => void submit()}
                disabled={saving}
                className={pillButtonClasses({ fullWidth: true })}
              >
                {saving ? 'Wrapping up…' : 'Wrap up today'}
              </button>
            </>
          )}

          <Link to="/plan" className={pillButtonClasses({ variant: 'ghost', fullWidth: true })}>
            Back to the timeline
          </Link>
        </>
      ) : null}
    </div>
  )
}
