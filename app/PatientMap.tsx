'use client'
import { useEffect, useRef, useState } from 'react'
import { LocationMap } from './LocationMap'

type Props = {
  patientId: string
}

type PatientLocation = {
  full_name: string
  current_address: string | null
  latitude: number | null
  longitude: number | null
}

type NearbyClinic = {
  clinic_id: number
  clinic_name: string | null
  clinic_address: string
  latitude: number
  longitude: number
  distance_m: number
}

export function PatientMap({patientId}: Props) {
  const [location, setLocation] = useState<PatientLocation | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedFunction, setSelectedFunction] = useState('')
  const [clinics, setClinics] = useState<NearbyClinic[]>([])
  const [clinicsLoading, setClinicsLoading] = useState(false)
  const [clinicsError, setClinicsError] = useState('')
  const clinicSearchController = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    fetch(`/api/patients/${patientId}/profile`, {signal: controller.signal})
      .then(async response => {
        if (!response.ok) {
          const result = await response.json().catch(() => null)
          throw new Error(result?.error || 'Unable to load patient location')
        }
        return response.json() as Promise<PatientLocation>
      })
      .then(profile => setLocation(profile))
      .catch(reason => {
        if (reason instanceof Error && reason.name !== 'AbortError') {
          setError(reason.message)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => {
      controller.abort()
      clinicSearchController.current?.abort()
    }
  }, [patientId])

  const handleFunctionChange = async (value: string) => {
    setSelectedFunction(value)
    setClinics([])
    setClinicsError('')
    setClinicsLoading(false)
    clinicSearchController.current?.abort()

    if (value !== 'nearest-clinics') return

    const controller = new AbortController()
    clinicSearchController.current = controller
    setClinicsLoading(true)
    try {
      const response = await fetch(`/api/patients/${patientId}/nearby-clinics`, {
        signal: controller.signal,
      })
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || 'Unable to find nearby clinics')
      }
      setClinics(result as NearbyClinic[])
    } catch (reason) {
      if (reason instanceof Error && reason.name !== 'AbortError') {
        setClinicsError(reason.message)
      }
    } finally {
      if (!controller.signal.aborted) setClinicsLoading(false)
    }
  }

  if (loading) return <section className="panel"><p role="status">Loading patient location…</p></section>
  if (error || !location) {
    return <section className="panel"><p role="alert">{error || 'Patient location is unavailable.'}</p></section>
  }

  const hasLocation = location.latitude !== null && location.longitude !== null

  return <section className="panel patientMapPanel">
    <h2>{location.full_name} · Current location</h2>
    <p>{location.current_address || 'No pickup address is saved.'}</p>
    {hasLocation
      ? <p className="mapCoordinates">
        Coordinates: {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
      </p>
      : <p role="status">No current location is saved for this patient.</p>}
    <label className="patientMapFunction">
      Search
      <select
        aria-label="Search"
        value={selectedFunction}
        onChange={event => void handleFunctionChange(event.target.value)}
      >
        <option value="">Select</option>
        <option value="nearest-clinics">Clinic Nearest</option>
      </select>
    </label>
    {clinicsLoading && <p role="status">Đang tìm clinic gần nhất…</p>}
    {clinicsError && <p role="alert">{clinicsError}</p>}
    <LocationMap
      key={`${patientId}-${location.latitude}-${location.longitude}`}
      latitude={location.latitude}
      longitude={location.longitude}
      interactive={false}
      locations={selectedFunction === 'nearest-clinics'
        ? clinics.map(clinic => ({
          id: String(clinic.clinic_id),
          label: clinic.clinic_name || `Clinic ${clinic.clinic_id}`,
          latitude: clinic.latitude,
          longitude: clinic.longitude,
          highlight: true,
        }))
        : undefined}
    />
    {selectedFunction === 'nearest-clinics' && !clinicsLoading && !clinicsError && (
      clinics.length
        ? <ol className="nearestClinicList">
          {clinics.map((clinic, index) => (
            <li key={clinic.clinic_id}>
              <strong>{index + 1}. {clinic.clinic_name || `Clinic ${clinic.clinic_id}`}</strong>
              <span>{clinic.clinic_address} · {(clinic.distance_m / 1000).toFixed(1)} km</span>
            </li>
          ))}
        </ol>
        : <p role="status">Không tìm thấy clinic có tọa độ.</p>
    )}
    <p>Map data &copy; OpenStreetMap contributors.</p>
  </section>
}
