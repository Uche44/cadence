import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { ApiError, deleteAccount } from '../api/auth'
import type { OnboardingData, ProfilePatch } from '../api/onboarding'
import { useAuth } from '../auth/context'
import { pillButtonClasses } from '../components/buttonStyles'
import { Card, CardBody, CardTitle } from '../components/Card'
import { Input } from '../components/Input'
import { PillButton } from '../components/PillButton'
import { useOnboarding } from '../onboarding/context'
import { RulesSummary } from '../onboarding/RulesSummary'
import { formatTime } from '../onboarding/time'
import { useStop } from '../stop/context'

interface EmergencyContactCardProps {
  profile: OnboardingData['profile']
  onSave: (patch: ProfilePatch) => Promise<unknown>
}

function EmergencyContactCard({ profile, onSave }: EmergencyContactCardProps) {
  const [name, setName] = useState(profile.emergency_contact_name ?? '')
  const [phone, setPhone] = useState(profile.emergency_contact_phone ?? '')
  const [relationship, setRelationship] = useState(profile.emergency_contact_relationship ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const save = async () => {
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      await onSave({
        emergency_contact_name: name.trim() || null,
        emergency_contact_phone: phone.trim() || null,
        emergency_contact_relationship: relationship.trim() || null,
      })
      setSaved(true)
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'We could not save your contact. Try again.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardTitle>Emergency contact</CardTitle>
      <CardBody>Shown on the stop screen if you ever need to pause for the day.</CardBody>
      <div className="mt-3 flex flex-col gap-3">
        <Input
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Jordan Lee"
        />
        <Input
          label="Relationship"
          value={relationship}
          onChange={(event) => setRelationship(event.target.value)}
          placeholder="Spouse"
        />
        <Input
          label="Phone"
          type="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="(555) 019-2834"
        />
      </div>
      {error ? (
        <p className="mt-2 text-body-sm text-danger-ink" role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className="mt-2 text-body-sm text-ink" role="status">
          Emergency contact saved.
        </p>
      ) : null}
      <PillButton
        variant="secondary"
        className="mt-3"
        disabled={saving}
        onClick={() => void save()}
      >
        {saving ? 'Saving…' : 'Save emergency contact'}
      </PillButton>
    </Card>
  )
}

export function Profile() {
  const { user, signOut } = useAuth()
  const { data, editProfile } = useOnboarding()
  const { refresh: refreshStop } = useStop()
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const handleSignOut = async () => {
    navigate('/', { replace: true })
    await signOut()
  }

  const handleDelete = async () => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteAccount()
      navigate('/', { replace: true })
      await signOut()
    } catch (caught) {
      setDeleteError(
        caught instanceof ApiError
          ? caught.message
          : 'We could not delete your account. Try again.',
      )
      setDeleting(false)
    }
  }

  const saveEmergencyContact = async (patch: ProfilePatch) => {
    const next = await editProfile(patch)
    // The stop screen reads the contact from its own snapshot, so refresh it
    // now rather than making the user reload before the number appears.
    try {
      await refreshStop()
    } catch {
      // The stop screen has its own retry; saving the contact still succeeded.
    }
    return next
  }

  const equipmentLabels =
    data?.profile.equipment.map(
      (key) => data.options.equipment.find((option) => option.key === key)?.label ?? key,
    ) ?? []

  return (
    <div className="flex flex-col gap-4 py-3">
      <p className="text-label-md text-accent-strong">Profile</p>
      <h1 className="text-display-mobile">Your setup</h1>

      {user ? (
        <Card tone="lavender">
          <CardTitle>{user.displayName}</CardTitle>
          <CardBody>{user.email}</CardBody>
        </Card>
      ) : null}

      {data ? (
        <>
          <Card>
            <CardTitle>Health</CardTitle>
            <CardBody>
              {data.profile.conditions.length > 0
                ? data.profile.conditions.join(', ')
                : 'No conditions — general fitness guidance.'}
            </CardBody>
            <p className="mt-2 text-body-sm text-muted">
              Doctor clearance: {data.profile.doctor_clearance ? 'given' : 'not yet'}
            </p>
            <Link
              to="/onboarding/health"
              className={pillButtonClasses({ variant: 'ghost', className: 'mt-2 w-fit' })}
            >
              Edit health
            </Link>
          </Card>

          <Card>
            <CardTitle>Your day</CardTitle>
            <CardBody>
              Awake {formatTime(data.profile.wake_minute)} to {formatTime(data.profile.bed_minute)}.
            </CardBody>
            <p className="mt-2 text-body-sm text-muted">
              {equipmentLabels.length > 0
                ? `Equipment: ${equipmentLabels.join(', ')}.`
                : 'No equipment selected.'}
            </p>
            <Link
              to="/onboarding/routine"
              className={pillButtonClasses({ variant: 'ghost', className: 'mt-2 w-fit' })}
            >
              Edit routine
            </Link>
          </Card>

          <EmergencyContactCard profile={data.profile} onSave={saveEmergencyContact} />

          <Card>
            <CardTitle>What you enjoy</CardTitle>
            <CardBody>{data.profile.interests.join(' · ')}</CardBody>
            <Link
              to="/onboarding/interests"
              className={pillButtonClasses({ variant: 'ghost', className: 'mt-2 w-fit' })}
            >
              Edit interests
            </Link>
          </Card>

          <RulesSummary rules={data.rules} />

          <Link
            to="/onboarding/health"
            className={pillButtonClasses({ variant: 'secondary', fullWidth: true })}
          >
            Edit your setup
          </Link>
        </>
      ) : null}

      <Card tone="blush">
        <CardTitle>Delete account</CardTitle>
        <CardBody>
          This removes your profile, check-ins, plans, sessions, and notes. It cannot be undone.
        </CardBody>
        {deleteError ? (
          <p className="mt-2 text-body-sm text-danger-ink" role="alert">
            {deleteError}
          </p>
        ) : null}
        {confirmDelete ? (
          <div className="mt-3 flex flex-col gap-2">
            <PillButton
              variant="danger"
              fullWidth
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting ? 'Deleting…' : 'Yes, delete everything'}
            </PillButton>
            <PillButton
              variant="secondary"
              fullWidth
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
            >
              Keep my account
            </PillButton>
          </div>
        ) : (
          <PillButton
            variant="danger"
            fullWidth
            className="mt-3"
            onClick={() => setConfirmDelete(true)}
          >
            Delete my account
          </PillButton>
        )}
      </Card>

      <PillButton variant="secondary" fullWidth onClick={() => void handleSignOut()}>
        Log out
      </PillButton>
    </div>
  )
}
