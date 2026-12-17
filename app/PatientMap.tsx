'use client'
import { useEffect, useState } from 'react'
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

export function PatientMap({patientId}: Props) {
  const [location, setLocation] = useState<PatientLocation | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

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

    return () => controller.abort()
  }, [patientId])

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
    <LocationMap
      key={`${patientId}-${location.latitude}-${location.longitude}`}
      latitude={location.latitude}
      longitude={location.longitude}
      interactive={false}
    />
    <p>Map data &copy; OpenStreetMap contributors.</p>
  </section>
}
