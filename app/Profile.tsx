'use client'
import { FormEvent, useEffect, useState } from 'react'
import { Check, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react'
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

type EmergencyLocation = {
  patient_id: number
  location_no: number
  longitude: number | string
  latitude: number | string
  emergency_address: string | null
}

type LocationForm = {
  address: string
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
  const [emergencyLocations, setEmergencyLocations] = useState<EmergencyLocation[]>([])
  const [editingLocationNo, setEditingLocationNo] = useState<number | null>(null)
  const [locationForm, setLocationForm] = useState<LocationForm>({address: '', longitude: '', latitude: ''})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [locationsLoading, setLocationsLoading] = useState(true)
  const [locationsSaving, setLocationsSaving] = useState(false)
  const [locationsError, setLocationsError] = useState('')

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

  useEffect(() => {
    const controller = new AbortController()

    fetch(`/api/patients/${patientId}/emergency-locations`, {signal: controller.signal})
      .then(async response => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'Unable to load emergency locations')
        return result as EmergencyLocation[]
      })
      .then(data => setEmergencyLocations(data))
      .catch(reason => {
        if (reason instanceof Error && reason.name !== 'AbortError') {
          setLocationsError(reason.message)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLocationsLoading(false)
      })

    return () => controller.abort()
  }, [patientId])

  const update = (key: keyof ProfileForm, value: string) => {
    setForm(current => ({...current, [key]: value}))
  }

  const beginAddLocation = () => {
    const nextLocationNo = Math.max(0, ...emergencyLocations.map(location => location.location_no)) + 1
    setEditingLocationNo(nextLocationNo)
    setLocationForm({address: '', longitude: '', latitude: ''})
    setLocationsError('')
  }

  const beginEditLocation = (location: EmergencyLocation) => {
    setEditingLocationNo(location.location_no)
    setLocationForm({
      address: location.emergency_address || '',
      longitude: String(location.longitude),
      latitude: String(location.latitude),
    })
    setLocationsError('')
  }

  const saveEmergencyLocation = async () => {
    const locationNo = editingLocationNo
    if (locationNo === null) {
      setLocationsError('Select an emergency location to save.')
      return
    }

    const address = locationForm.address.trim()
    const longitude = locationForm.longitude.trim() === '' ? NaN : Number(locationForm.longitude)
    const latitude = locationForm.latitude.trim() === '' ? NaN : Number(locationForm.latitude)
    if (!address || address.length > 500) {
      setLocationsError('Enter an address up to 500 characters.')
      return
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180
      || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      setLocationsError('Enter valid longitude and latitude coordinates.')
      return
    }

    setLocationsSaving(true)
    setLocationsError('')
    try {
      const response = await fetch(`/api/patients/${patientId}/emergency-locations`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({locationNo, emergency_address: address, longitude, latitude}),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || 'Unable to save emergency location')

      setEmergencyLocations(current => {
        const updated = current.filter(location => location.location_no !== locationNo)
        updated.push({
          patient_id: Number(patientId),
          location_no: locationNo,
          emergency_address: address,
          longitude,
          latitude,
        })
        return updated.sort((first, second) => first.location_no - second.location_no)
      })
      setEditingLocationNo(null)
    } catch (reason) {
      setLocationsError(reason instanceof Error ? reason.message : 'Unable to save emergency location')
    } finally {
      setLocationsSaving(false)
    }
  }

  const deleteEmergencyLocation = async (locationNo: number) => {
    setLocationsSaving(true)
    setLocationsError('')
    try {
      const response = await fetch(`/api/patients/${patientId}/emergency-locations/${locationNo}`, {
        method: 'DELETE',
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || 'Unable to delete emergency location')

      setEmergencyLocations(current => current.filter(location => location.location_no !== locationNo))
      if (editingLocationNo === locationNo) setEditingLocationNo(null)
    } catch (reason) {
      setLocationsError(reason instanceof Error ? reason.message : 'Unable to delete emergency location')
    } finally {
      setLocationsSaving(false)
    }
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
    <h3 className="fieldLabel">Current location</h3>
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
    <section className="emergencyLocations">
      <div className="profileSectionHeader">
        <div>
          <h3 className="profileSectionTitle">Emergency locations</h3>
          <p className="profileSectionDescription">Save addresses and map points that may be useful during an emergency.</p>
        </div>
        {editingLocationNo === null && <button type="button" className="primary profileAddButton"
                                               disabled={locationsSaving || locationsLoading} onClick={beginAddLocation}>
          <Plus size={17} aria-hidden="true"/> Add location
        </button>}
      </div>
      {locationsLoading ? <p className="profileLoading" role="status">Loading saved locations…</p> : <>
        {emergencyLocations.length
          ? <div className="emergencyLocationList">
            {emergencyLocations.map(location => <article className="emergencyLocationCard" key={location.location_no}>
              <span className="emergencyLocationIcon"><MapPin size={20} aria-hidden="true"/></span>
              <div className="emergencyLocationDetails">
                <h4>Emergency location {location.location_no}</h4>
                <p className="emergencyLocationAddress">{location.emergency_address?.trim() || 'Address not provided'}</p>
                <p className="emergencyLocationCoordinates">
                  {Number(location.latitude).toFixed(6)}, {Number(location.longitude).toFixed(6)}
                </p>
              </div>
              <div className="emergencyLocationActions">
                <button type="button" className="profileActionButton" disabled={locationsSaving}
                        onClick={() => beginEditLocation(location)} aria-label={`Edit emergency location ${location.location_no}`}>
                  <Pencil size={15} aria-hidden="true"/> Edit
                </button>
                <button type="button" className="profileActionButton danger" disabled={locationsSaving}
                        onClick={() => deleteEmergencyLocation(location.location_no)}
                        aria-label={`Delete emergency location ${location.location_no}`}>
                  <Trash2 size={15} aria-hidden="true"/> Delete
                </button>
              </div>
            </article>)}
          </div>
          : <div className="emergencyLocationEmpty">
            <span className="emergencyLocationIcon"><MapPin size={20} aria-hidden="true"/></span>
            <div><strong>No emergency locations yet</strong><p>Add an address and map point to make pickup easier.</p></div>
          </div>}
        {editingLocationNo !== null && <section className="emergencyLocationEditor">
          <div className="emergencyLocationEditorHeading">
            <div>
              <h4>{emergencyLocations.some(location => location.location_no === editingLocationNo) ? 'Edit location' : 'Add a location'}</h4>
              <p>Enter the street address, then choose its point on the map.</p>
            </div>
            <button type="button" className="profileCloseButton" disabled={locationsSaving}
                    onClick={() => setEditingLocationNo(null)} aria-label="Cancel editing">
              <X size={18} aria-hidden="true"/>
            </button>
          </div>
          <label>Address
            <input type="text" maxLength={500} required value={locationForm.address}
                   placeholder="Street, building, apartment or other directions"
                   onChange={event => setLocationForm(current => ({...current, address: event.target.value}))}/>
          </label>
          <LocationMap
            latitude={locationForm.latitude.trim() === '' ? null : Number(locationForm.latitude)}
            longitude={locationForm.longitude.trim() === '' ? null : Number(locationForm.longitude)}
            onChange={(latitude, longitude) => setLocationForm(current => ({
              ...current,
              latitude: latitude.toFixed(6),
              longitude: longitude.toFixed(6),
            }))}
          />
          <div className="profileGrid">
            <label>Longitude<input type="number" step="any" min={-180} max={180} value={locationForm.longitude}
                                   onChange={event => setLocationForm(current => ({...current, longitude: event.target.value}))}/></label>
            <label>Latitude<input type="number" step="any" min={-90} max={90} value={locationForm.latitude}
                                  onChange={event => setLocationForm(current => ({...current, latitude: event.target.value}))}/></label>
          </div>
          <div className="profileEditorActions">
            <button type="button" className="profileActionButton" disabled={locationsSaving}
                    onClick={() => setEditingLocationNo(null)}>Cancel</button>
            <button type="button" className="primary" disabled={locationsSaving} onClick={saveEmergencyLocation}>
              <Check size={17} aria-hidden="true"/>
              {locationsSaving ? 'Saving…' : 'Save location'}
            </button>
          </div>
        </section>}
      </>}
      {locationsError && <p role="alert" className="profileError">{locationsError}</p>}
    </section>
    {error && <p role="alert">{error}</p>}
    <div className="profileSaveRow">
      <button className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
    </div>
  </form>
}
