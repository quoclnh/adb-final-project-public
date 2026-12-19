'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, X } from 'lucide-react'
import './manager-resource-availability.css'

type ResourceType = 'doctor' | 'car'
type CandidateDoctor = { doctor_id: number; doctor_name: string; clinic_id: number; clinic_address: string | null; area_id: number }
type CandidateCar = { patrol_car_id: number; crew_member_id: number; crew_member_name: string; area_id: number; distance_to_patient_m: number }
type AffectedAppointment = {
  appointment_id: number; patient_id: number; patient_name: string; scheduled_start: string;
  scheduled_end: string; appointment_type: string; pickup_address: string | null;
  candidates: CandidateDoctor[] | CandidateCar[]
}
type DoctorResource = { doctor_id: number; doctor_name: string; clinic_address: string | null; availability_hours: string; availability_session_count: number; active_appointment_count: number }
type CarResource = { patrol_car_id: number; current_location_geojson: string | null; covered_areas: string; coverage_hours: string; active_appointment_count: number; crew_names: string }
type Props = { resourceType: ResourceType; refresh: () => void }

function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
function displayTime(value: string) {
  return new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function ManagerResourceAvailability({ resourceType, refresh }: Props) {
  const [day, setDay] = useState(todayKey)
  const [resources, setResources] = useState<Array<DoctorResource | CarResource>>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [appointments, setAppointments] = useState<AffectedAppointment[]>([])
  const [choices, setChoices] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState(true)
  const [modalLoading, setModalLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [modalError, setModalError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)

  const loadResources = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/manager-resource-availability?role=Manager&type=${resourceType}&day=${day}`, { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to load availability.')
      setResources(data.resources || [])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load availability.')
      setResources([])
    } finally {
      setLoading(false)
    }
  }, [day, resourceType])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadResources(), 0)
    return () => window.clearTimeout(timer)
  }, [loadResources])

  const openResource = async (id: number) => {
    setSelectedId(id)
    setAppointments([])
    setChoices({})
    setModalError('')
    setNotice('')
    setModalLoading(true)
    try {
      const response = await fetch(`/api/manager-resource-availability?role=Manager&type=${resourceType}&day=${day}&resourceId=${id}`, { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to load affected appointments.')
      const rows = data.appointments as AffectedAppointment[]
      setAppointments(rows)
      setChoices(Object.fromEntries(rows.map(row => [row.appointment_id, ''])))
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : 'Unable to load affected appointments.')
    } finally {
      setModalLoading(false)
    }
  }

  const missingChoices = useMemo(() => appointments.filter(row => !choices[row.appointment_id]), [appointments, choices])
  const closeModal = () => { if (!saving) { setSelectedId(null); setConfirmOpen(false) } }

  const save = async () => {
    if (selectedId === null || missingChoices.length) return
    setSaving(true)
    setModalError('')
    try {
      const response = await fetch('/api/manager-resource-availability', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'Manager', type: resourceType, day, resourceId: selectedId,
          replacements: appointments.map(row => ({ appointmentId: row.appointment_id, replacementId: Number(choices[row.appointment_id]) })),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to update availability.')
      setNotice(`Updated successfully. ${data.reassigned} appointment(s) reassigned.`)
      setSelectedId(null)
      setConfirmOpen(false)
      await loadResources()
      refresh()
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : 'Unable to update availability.')
    } finally {
      setSaving(false)
    }
  }

  return <section className="panel mra-panel">
    <div className="mra-toolbar">
      <div><h2>{resourceType === 'doctor' ? 'Doctors scheduled for the day' : 'Patrol cars operating for the day'}</h2>
        <p>Choose a date to review resources scheduled for the entire day.</p></div>
      <label className="mra-date"><CalendarDays size={17}/><span>Date</span>
        <input type="date" value={day} onChange={event => { setDay(event.target.value); setNotice(''); setSelectedId(null) }}/>
      </label>
    </div>
    {notice && <p className="mra-notice" role="status">{notice}</p>}
    {error && <p className="mra-error" role="alert">{error}</p>}
    {loading ? <p role="status">Loading availability…</p> : resourceType === 'doctor' ? <div className="mra-table-wrap">
      <table className="mra-table"><thead><tr><th>Doctor</th><th>Clinic address</th><th>Availability</th><th>Active appointments</th><th></th></tr></thead>
        <tbody>{(resources as DoctorResource[]).map(row => <tr key={row.doctor_id}>
          <td><strong>{row.doctor_name}</strong><small>ID: {row.doctor_id}</small></td>
          <td>{row.clinic_address || 'No clinic address'}</td><td>{row.availability_hours}</td>
          <td>{row.active_appointment_count}</td><td><button type="button" className="mra-action" onClick={() => void openResource(row.doctor_id)}>Mark unavailable</button></td>
        </tr>)}</tbody></table>
      {(resources.length === 0) && <p className="mra-empty">No doctors have availability registered for this date.</p>}
    </div> : <div className="mra-table-wrap">
      <table className="mra-table"><thead><tr><th>Patrol car</th><th>Covered areas</th><th>Coverage hours</th><th>Crew</th><th>Active appointments</th><th></th></tr></thead>
        <tbody>{(resources as CarResource[]).map(row => <tr key={row.patrol_car_id}>
          <td><strong>Patrol car #{row.patrol_car_id}</strong><small>{row.current_location_geojson ? 'Current location available' : 'Current location unavailable'}</small></td>
          <td>{row.covered_areas || 'No areas listed'}</td><td>{row.coverage_hours || 'No coverage hours'}</td><td>{row.crew_names}</td>
          <td>{row.active_appointment_count}</td><td><button type="button" className="mra-action" onClick={() => void openResource(row.patrol_car_id)}>Mark unavailable</button></td>
        </tr>)}</tbody></table>
      {(resources.length === 0) && <p className="mra-empty">No patrol cars have an operating schedule for this date.</p>}
    </div>}

    {selectedId !== null && <div className="mra-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeModal() }}>
      <section className="mra-modal" role="dialog" aria-modal="true" aria-labelledby="mra-modal-title">
        <div className="mra-modal-heading"><div><h2 id="mra-modal-title">Mark {resourceType === 'doctor' ? 'doctor' : 'patrol car'} unavailable</h2>
          <p>{resourceType === 'doctor' ? `Doctor #${selectedId}` : `Patrol car #${selectedId}`} · {day}</p></div>
          <button type="button" className="mra-close" aria-label="Close" onClick={closeModal} disabled={saving}><X size={19}/></button></div>
        {modalLoading ? <p role="status">Finding affected appointments and replacements…</p> : <>
          <p className="mra-explainer">All active appointments on this date must be reassigned before this resource can be made unavailable. Appointment times will remain unchanged.</p>
          {modalError && <p className="mra-error" role="alert">{modalError}</p>}
          {appointments.length === 0 ? <p className="mra-empty">No active appointments are assigned to this resource on this date. You can mark it unavailable immediately.</p> : <div className="mra-table-wrap mra-modal-table-wrap">
            <table className="mra-table"><thead><tr><th>Appointment</th><th>Patient</th><th>Time</th><th>{resourceType === 'doctor' ? 'Replacement doctor' : 'Replacement patrol car'}</th></tr></thead>
              <tbody>{appointments.map(row => <tr key={row.appointment_id}>
                <td>#{row.appointment_id}<small>{row.appointment_type}</small></td><td>{row.patient_name}<small>ID: {row.patient_id}</small></td>
                <td>{displayTime(row.scheduled_start)}<small>to {displayTime(row.scheduled_end)}</small></td>
                <td><select aria-label={`Replacement for appointment ${row.appointment_id}`} value={choices[row.appointment_id] || ''} disabled={saving}
                  onChange={event => setChoices(current => ({ ...current, [row.appointment_id]: event.target.value }))}>
                  <option value="">Select replacement</option>
                  {(row.candidates as Array<CandidateDoctor | CandidateCar>).map(candidate => resourceType === 'doctor'
                    ? <option key={(candidate as CandidateDoctor).doctor_id} value={(candidate as CandidateDoctor).doctor_id}>{(candidate as CandidateDoctor).doctor_name} · {(candidate as CandidateDoctor).clinic_address || 'Clinic address unavailable'}</option>
                    : <option key={(candidate as CandidateCar).patrol_car_id} value={(candidate as CandidateCar).patrol_car_id}>Car #{(candidate as CandidateCar).patrol_car_id} · {(candidate as CandidateCar).crew_member_name} · {((candidate as CandidateCar).distance_to_patient_m / 1000).toFixed(1)} km</option>)}
                </select>{row.candidates.length === 0 && <small className="mra-no-candidate">No eligible replacement found</small>}</td>
              </tr>)}</tbody></table>
          </div>}
          {appointments.length > 0 && missingChoices.length > 0 && <p className="mra-hint">Choose a replacement for each appointment ({missingChoices.length} remaining).</p>}
          <div className="mra-actions"><button type="button" className="mra-secondary" onClick={closeModal} disabled={saving}>Cancel</button>
            <button type="button" className="mra-action" onClick={() => setConfirmOpen(true)} disabled={saving || modalLoading || missingChoices.length > 0}>Update and mark unavailable</button></div>
          {confirmOpen && <div className="mra-confirm"><p>This will reassign {appointments.length} appointment(s) and remove this resource&apos;s availability for the entire day. Continue?</p>
            <div className="mra-actions"><button type="button" className="mra-secondary" onClick={() => setConfirmOpen(false)} disabled={saving}>Back</button>
              <button type="button" className="mra-action" onClick={() => void save()} disabled={saving}>{saving ? 'Updating…' : 'Confirm update'}</button></div></div>}
        </>}
      </section>
    </div>}
  </section>
}
