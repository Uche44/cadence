import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'

import { ApiError } from '../api/auth'
import { useStop } from '../stop/context'
import { Card, CardBody, CardTitle } from '../components/Card'
import { PillButton } from '../components/PillButton'
import { pillButtonClasses } from '../components/buttonStyles'
import { AlertTriangleIcon, HeartIcon, ShieldCheckIcon } from '../components/icons'

function formatRecorded(value: string): string {
  const moment = new Date(value)
  if (Number.isNaN(moment.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(moment)
}

function RestedState() {
  return (
    <div className="flex flex-col gap-5 py-1">
      <header className="flex flex-col gap-2">
        <p className="inline-flex w-fit items-center gap-2 rounded-pill bg-mint px-3 py-1 text-label-sm uppercase tracking-wide text-ink">
          <ShieldCheckIcon width={16} height={16} aria-hidden="true" />
          Day closed
        </p>
        <h1 className="text-display-mobile">Rest saved for today</h1>
        <p className="text-body-md text-muted">
          You chose rest. That is a complete answer for today.
        </p>
      </header>

      <Card tone="mint">
        <CardTitle>No penalty, no catch-up</CardTitle>
        <CardBody>
          No completion, skip, or streak change was recorded. Your notes stay available for a later
          appointment.
        </CardBody>
      </Card>

      <Link to="/today" className={pillButtonClasses({ variant: 'secondary', fullWidth: true })}>
        Back to today
      </Link>
    </div>
  )
}

export function StopScreen() {
  const { status, data, error, refresh, rest, addNote } = useStop()
  const [note, setNote] = useState('')
  const [resting, setResting] = useState(false)
  const [savingNote, setSavingNote] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [noteSaved, setNoteSaved] = useState(false)

  if (status === 'idle' || status === 'loading') {
    return (
      <p className="py-8 text-center text-body-md text-muted" role="status">
        Checking today…
      </p>
    )
  }

  if (status === 'error' || !data) {
    return (
      <div className="flex flex-col items-start gap-4 py-6">
        <p className="text-body-md text-muted" role="alert">
          {error ?? 'We could not load the stop state.'}
        </p>
        <PillButton variant="secondary" onClick={() => void refresh()}>
          Try again
        </PillButton>
      </div>
    )
  }

  if (data.rested) {
    return <RestedState />
  }

  if (!data.active) {
    return <Navigate to="/today" replace />
  }

  const handleRest = async () => {
    if (resting) return
    setResting(true)
    setActionError(null)
    try {
      await rest()
    } catch (caught) {
      setActionError(
        caught instanceof ApiError ? caught.message : 'We could not save your rest. Try again.',
      )
    } finally {
      setResting(false)
    }
  }

  const handleNote = async () => {
    const text = note.trim()
    if (!text || savingNote) return
    setSavingNote(true)
    setActionError(null)
    try {
      await addNote(text)
      setNote('')
      setNoteSaved(true)
    } catch (caught) {
      setActionError(
        caught instanceof ApiError ? caught.message : 'We could not save your note. Try again.',
      )
    } finally {
      setSavingNote(false)
    }
  }

  const contact = data.emergency_contact

  return (
    <div className="flex flex-col gap-5 py-1">
      <header className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden="true"
          className="inline-flex size-16 items-center justify-center rounded-pill bg-blush text-danger-ink"
        >
          <HeartIcon width={30} height={30} />
        </span>
        <p className="inline-flex items-center gap-2 rounded-pill bg-blush px-3 py-1 text-label-sm uppercase tracking-wide text-danger-ink">
          <AlertTriangleIcon width={16} height={16} aria-hidden="true" />
          Safety protocol active
        </p>
        <h1 className="text-display-mobile">Let&apos;s pause for today</h1>
        <p className="max-w-sm text-body-md text-muted">
          Your body is giving you clear signals. There is no failure in resting — stopping when you
          need to is true progress.
        </p>
      </header>

      <Card tone="apricot">
        <CardTitle>If you are experiencing any of:</CardTitle>
        <ul className="mt-2 flex flex-col gap-2">
          {data.red_flag_symptoms.map((symptom) => (
            <li
              key={symptom}
              className="flex items-start gap-2 rounded-pill bg-surface px-3 py-2 text-body-sm text-ink"
            >
              <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-pill bg-danger" />
              <span className="font-semibold">{symptom}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 rounded-md bg-surface p-3 text-body-sm text-ink">{data.guidance}</p>
        <p className="mt-2 text-body-sm text-ink">Today is for rest. Nothing is expected of you.</p>
      </Card>

      <Card>
        <CardTitle>Emergency contact</CardTitle>
        {contact ? (
          <>
            <p className="mt-1 text-body-md text-ink">
              {contact.name}
              {contact.relationship ? (
                <span className="text-muted"> ({contact.relationship})</span>
              ) : null}
            </p>
            <p className="text-body-sm text-muted">{contact.phone}</p>
            <a
              href={contact.tel}
              aria-label={`Quick dial ${contact.name}`}
              className={pillButtonClasses({
                variant: 'danger',
                fullWidth: true,
                size: 'lg',
                className: 'mt-3',
              })}
            >
              <HeartIcon width={20} height={20} aria-hidden="true" />
              Call {contact.name}
            </a>
            <p className="mt-2 text-body-sm text-muted">{data.emergency_guidance}</p>
          </>
        ) : (
          <>
            <p className="mt-1 text-body-md text-ink">{data.emergency_guidance}</p>
            <Link
              to="/profile"
              className={pillButtonClasses({
                variant: 'secondary',
                fullWidth: true,
                className: 'mt-3',
              })}
            >
              Add an emergency contact
            </Link>
          </>
        )}
      </Card>

      <PillButton
        variant="secondary"
        size="lg"
        fullWidth
        disabled={resting}
        onClick={() => void handleRest()}
      >
        {resting ? 'Saving…' : "I'm feeling better, rest for today"}
      </PillButton>

      <Card tone="lavender-soft">
        <CardTitle>Symptom note</CardTitle>
        <CardBody>
          Keep a timestamped record for a later appointment. Notes stay with your record.
        </CardBody>
        <label className="mt-3 flex flex-col gap-2">
          <span className="text-label-lg text-ink">What did you notice?</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
            rows={3}
            placeholder="Chest tightness when I stood up…"
            className="min-h-24 rounded-md border-[1.5px] border-transparent bg-surface px-4 py-3 text-body-md text-ink"
          />
        </label>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-label-sm text-muted">{note.length} / 2000</span>
          <PillButton
            variant="secondary"
            disabled={!note.trim() || savingNote}
            onClick={() => void handleNote()}
          >
            {savingNote ? 'Saving…' : 'Save note'}
          </PillButton>
        </div>

        {noteSaved ? (
          <p className="mt-2 text-body-sm text-ink" role="status">
            Note saved with today&apos;s timestamp.
          </p>
        ) : null}

        {data.notes.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-2">
            {data.notes.map((saved) => (
              <li key={saved.id} className="rounded-md bg-surface p-3">
                <p className="text-body-sm text-ink">{saved.note}</p>
                <p className="mt-1 text-label-sm text-muted">{formatRecorded(saved.recorded_at)}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      {actionError ? (
        <p
          className="rounded-md bg-danger-soft px-3 py-2 text-body-sm text-danger-ink"
          role="alert"
        >
          {actionError}
        </p>
      ) : null}
    </div>
  )
}
