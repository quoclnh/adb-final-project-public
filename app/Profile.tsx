'use client'
import { FormEvent, useEffect, useState } from 'react'
import { LocationMap } from './LocationMap'

type PatientProfile = {
  patient_id: number
  full_name: string
  identity_number: string
  date_of_birth: string
  contact_phone: string | null
  contact_email: string | null
  current_address: string | null
  longitude: number | null
  latitude: number | null
}

type ProfileForm = {
  contact_phone: string
  contact_email: string
  current_address: string
  longitude: string
  latitude: string
}

type Props = {
  patientId: string
  onSave: (name: string, address: string) => void
}

const emptyForm: ProfileForm = {
  contact_phone: '',
  contact_email: '',
  current_address: '',
  longitude: '',
  latitude: '',
}

export function Profile({patientId, onSave}: Props) {
  const [profile, setProfile] = useState<PatientProfile | null>(null)
  const [form, setForm] = useState<ProfileForm>(emptyForm)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    fetch(`/api/patients/${patientId}/profile`, {signal: controller.signal})
      .then(async response => {
        if (!response.ok) {
          const result = await response.json().catch(() => null)
          throw new Error(result?.error || 'Unable to load patient profile')
        }
        return response.json() as Promise<PatientProfile>
      })
      .then(data => {
        setProfile(data)
        setForm({
          contact_phone: data.contact_phone || '',
          contact_email: data.contact_email || '',
          current_address: data.current_address || '',
          longitude: data.longitude == null ? '' : String(data.longitude),
          latitude: data.latitude == null ? '' : String(data.latitude),
        })
        setError('')
      })
      .catch(reason => {
        if (reason instanceof Error && reason.name !== 'AbortError') {
          setError(reason.message)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [patientId])

  const update = (key: keyof ProfileForm, value: string) => {
    setForm(current => ({...current, [key]: value}))
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if ((Boolean(form.longitude) !== Boolean(form.latitude))) {
      setError('Enter both coordinates, or leave both empty.')
      return
    }

    setSaving(true)
    setError('')
    try {
      const response = await fetch(`/api/patients/${patientId}/profile`, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(form),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to update patient profile')

      const updatedProfile = result as PatientProfile
      setProfile(updatedProfile)
      setForm({
        contact_phone: updatedProfile.contact_phone || '',
        contact_email: updatedProfile.contact_email || '',
        current_address: updatedProfile.current_address || '',
        longitude: updatedProfile.longitude == null ? '' : String(updatedProfile.longitude),
        latitude: updatedProfile.latitude == null ? '' : String(updatedProfile.latitude),
      })
      onSave(updatedProfile.full_name, updatedProfile.current_address || '')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to update patient profile')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p role="status">Loading patient profile…</p>
  if (!profile) return <section className="panel form"><p role="alert">{error}</p></section>

  return <form className="panel form" onSubmit={save}>
    <h2>Patient profile</h2><p>Profile details are loaded from the patient database.</p>
    <div className="profileGrid">
      <label>Patient ID<input value={profile.patient_id} readOnly/></label>
      <label>Full name<input value={profile.full_name} readOnly/></label>
      <label>Identity number<input value={profile.identity_number} readOnly/></label>
      <label>Date of birth<input type="date" value={profile.date_of_birth} readOnly/></label>
      <label>Contact phone<input type="tel" maxLength={30} value={form.contact_phone}
                                 onChange={event => update('contact_phone', event.target.value)}/></label>
      <label>Contact email<input type="email" maxLength={255} value={form.contact_email}
                                 onChange={event => update('contact_email', event.target.value)}/></label>
      <label className="profileWide">Pickup address<textarea value={form.current_address}
                                                               onChange={event => update('current_address', event.target.value)}/></label>
    </div>
    <h2>Current location</h2><p>Geographic point in WGS 84 (SRID 4326).</p>
    <LocationMap
      latitude={form.latitude.trim() === '' ? null : Number(form.latitude)}
      longitude={form.longitude.trim() === '' ? null : Number(form.longitude)}
      onChange={(latitude, longitude) => setForm(current => ({
        ...current,
        latitude: latitude.toFixed(6),
        longitude: longitude.toFixed(6),
      }))}
    />
    <div className="profileGrid">
      <label>Longitude<input type="number" step="any" min={-180} max={180} value={form.longitude}
                             onChange={event => update('longitude', event.target.value)}/></label>
      <label>Latitude<input type="number" step="any" min={-90} max={90} value={form.latitude}
                            onChange={event => update('latitude', event.target.value)}/></label>
    </div>
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
  </form>
}
