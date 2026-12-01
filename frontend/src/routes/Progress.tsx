import { useEffect, useState } from 'react'

import { fetchProgress } from '../api/progress'
import type { DayStatus, ProgressData } from '../api/progress'
import { pillButtonClasses } from '../components/buttonStyles'
import { Card, CardBody, CardTitle } from '../components/Card'

const DAY_TONE: Record<DayStatus, string> = {
  active: 'bg-mint text-ink',
  rested: 'bg-lavender text-ink',
  missed: 'bg-apricot-soft text-warning-ink',
  pending: 'bg-sky-soft text-ink',
  future: 'bg-canvas-sunken text-muted',
}

const DAY_LABEL: Record<DayStatus, string> = {
  active: 'Completed a session',
  rested: 'Rested',
  missed: 'No session recorded',
  pending: 'Today, still open',
  future: 'Later this week',
}

function dayParts(value: string): { weekday: string; day: string } {
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return { weekday: '', day: value }
  const date = new Date(year, month - 1, day)
  return {
    weekday: new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(date),
    day: String(day),
  }
}

function percentLabel(value: number): string {
  return `${value}%`
}

export function Progress() {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [data, setData] = useState<ProgressData | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let live = true

    fetchProgress()
      .then((next) => {
        if (!live) return
        setData(next)
        setStatus('ready')
      })
      .catch(() => {
        if (live) setStatus('error')
      })

    return () => {
      live = false
    }
  }, [reloadKey])

  return (
    <div className="flex flex-col gap-4 py-3">
      <p className="text-label-md text-accent-strong">Progress</p>
      <h1 className="text-display-mobile">Paced consistency</h1>
      <p className="text-body-md text-muted">
        Only sessions you completed count as active time. Rest days are part of the rhythm.
      </p>

      {status === 'loading' ? (
        <p className="py-4 text-body-md text-muted" role="status">
          Reading your week…
        </p>
      ) : null}

      {status === 'error' ? (
        <Card tone="apricot">
          <p className="text-body-md text-muted" role="alert">
            We could not load your progress. Check your connection and try again.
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
        data.has_data ? (
          <>
            <Card tone="lavender">
              <p className="text-label-sm uppercase tracking-wide text-muted">Gentle streak</p>
              <CardTitle>
                {data.streak_days === 1 ? '1 day in rhythm' : `${data.streak_days} days in rhythm`}
              </CardTitle>
              <CardBody>
                Consecutive days with at least one completed session. A rested day sits alongside
                the streak without extending or breaking it.
              </CardBody>
            </Card>

            <div className="grid grid-cols-3 gap-2">
              <Card tone="mint" className="p-3">
                <p className="text-label-sm text-muted">Active time</p>
                <p className="text-headline-md text-ink">
                  {data.active_minutes}
                  <span className="text-body-sm font-normal text-muted"> min</span>
                </p>
              </Card>
              <Card tone="sky" className="p-3">
                <p className="text-label-sm text-muted">Completed</p>
                <p className="text-headline-md text-ink">
                  {data.completed_sessions}
                  <span className="text-body-sm font-normal text-muted">
                    {data.completed_sessions === 1 ? ' session' : ' sessions'}
                  </span>
                </p>
              </Card>
              <Card tone="apricot" className="p-3">
                <p className="text-label-sm text-muted">Pacing rate</p>
                <p className="text-headline-md text-ink">{percentLabel(data.pacing_rate)}</p>
              </Card>
            </div>
            <p className="text-body-sm text-muted">{data.pacing_definition}</p>

            <section className="flex flex-col gap-2" aria-labelledby="progress-week">
              <h2 id="progress-week" className="text-headline-sm">
                This week
              </h2>
              <ol className="grid grid-cols-7 gap-1.5">
                {data.days.map((day) => {
                  const parts = dayParts(day.date)
                  return (
                    <li key={day.date} className="flex flex-col items-center gap-1">
                      <span className="text-label-sm text-muted">{parts.weekday}</span>
                      <span
                        className={`flex min-h-11 w-full flex-col items-center justify-center rounded-lg text-label-lg ${DAY_TONE[day.status]}`}
                      >
                        {parts.day}
                        <span className="sr-only">{DAY_LABEL[day.status]}</span>
                      </span>
                    </li>
                  )
                })}
              </ol>
            </section>

            {data.breakdown.length > 0 ? (
              <section className="flex flex-col gap-3" aria-labelledby="progress-breakdown">
                <div className="flex flex-col gap-1">
                  <h2 id="progress-breakdown" className="text-headline-sm">
                    Movement you loved
                  </h2>
                  <p className="text-body-sm text-muted">
                    Completed minutes by the interest each session was paired with.
                  </p>
                </div>
                <ul className="flex flex-col gap-3">
                  {data.breakdown.map((item) => (
                    <li key={item.interest} className="flex flex-col gap-1.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-label-lg text-ink">{item.interest}</span>
                        <span className="text-label-md text-muted">
                          {item.minutes} min ({percentLabel(item.percent)})
                        </span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-pill bg-lavender-soft">
                        <div
                          className="h-full rounded-pill bg-accent"
                          style={{ width: `${item.percent}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        ) : (
          <Card tone="lavender-soft">
            <CardTitle>Your first session starts the record</CardTitle>
            <CardBody>
              When you complete a session, the minutes and the movement you chose will appear here.
              Nothing is estimated before then, and rest still counts as care.
            </CardBody>
          </Card>
        )
      ) : null}
    </div>
  )
}
