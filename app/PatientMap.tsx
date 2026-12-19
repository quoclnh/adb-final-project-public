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

type ClinicRoute = {
  route: GeoJSON.LineString
  meters: number
  minutes: number
  road: boolean
}

export function PatientMap({patientId}: Props) {
  const [location, setLocation] = useState<PatientLocation | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedFunction, setSelectedFunction] = useState('')
  const [clinics, setClinics] = useState<NearbyClinic[]>([])
  const [clinicsLoading, setClinicsLoading] = useState(false)
  const [clinicsError, setClinicsError] = useState('')
  const [selectedClinicId, setSelectedClinicId] = useState<string | null>(null)
  const [clinicRoute, setClinicRoute] = useState<ClinicRoute | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState('')
  const clinicSearchController = useRef<AbortController | null>(null)
  const routeController = useRef<AbortController | null>(null)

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
      routeController.current?.abort()
    }
  }, [patientId])

  const handleFunctionChange = async (value: string) => {
    setSelectedFunction(value)
    setClinics([])
    setClinicsError('')
    setClinicsLoading(false)
    clinicSearchController.current?.abort()
    routeController.current?.abort()
    setSelectedClinicId(null)
    setClinicRoute(null)
    setRouteError('')
    setRouteLoading(false)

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

  const selectClinic = async (clinicId: string) => {
    setSelectedClinicId(clinicId)
    setClinicRoute(null)
    setRouteError('')
    routeController.current?.abort()
    const controller = new AbortController()
    routeController.current = controller
    setRouteLoading(true)
    try {
      const response = await fetch(
        `/api/patients/${patientId}/nearby-clinics/${clinicId}/route`,
        {signal: controller.signal},
      )
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || 'Unable to calculate a route to the clinic')
      }
      setClinicRoute(result as ClinicRoute)
    } catch (reason) {
      if (reason instanceof Error && reason.name !== 'AbortError') {
        setRouteError(reason.message)
      }
    } finally {
      if (!controller.signal.aborted) setRouteLoading(false)
    }
  }

  if (loading) return <section className="panel"><p role="status">Loading patient location…</p></section>
  if (error || !location) {
    return <section className="panel"><p role="alert">{error || 'Patient location is unavailable.'}</p></section>
  }

  const hasLocation = location.latitude !== null && location.longitude !== null
  const showingClinics = selectedFunction === 'nearest-clinics'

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
        <option value="nearest-clinics">Find clinics near you</option>
      </select>
    </label>
    <div className={`patientMapLayout${showingClinics ? ' withClinicPanel' : ''}`}>
      <div className="patientMapColumn">
        <LocationMap
          key={`${patientId}-${location.latitude}-${location.longitude}`}
          latitude={location.latitude}
          longitude={location.longitude}
          interactive={false}
          locations={showingClinics
            ? clinics.map(clinic => ({
              id: String(clinic.clinic_id),
              label: clinic.clinic_name || `Clinic ${clinic.clinic_id}`,
              latitude: clinic.latitude,
              longitude: clinic.longitude,
              highlight: true,
            }))
            : undefined}
          selectedLocationId={selectedClinicId}
          onSelectLocation={id => void selectClinic(id)}
          route={clinicRoute?.route ?? null}
        />
        {routeLoading && <p role="status">Calculating route to clinic…</p>}
        {routeError && <p role="alert">{routeError}</p>}
        {clinicRoute && selectedClinicId && <p className="patientMapRouteSummary" role="status">
          Route to {clinics.find(clinic => String(clinic.clinic_id) === selectedClinicId)?.clinic_name || `Clinic ${selectedClinicId}`}:
          {' '}{(clinicRoute.meters / 1000).toFixed(1)} km, about {clinicRoute.minutes} min
          {!clinicRoute.road && ' (straight-line estimate; road route unavailable)'}
        </p>}
      </div>
      {showingClinics && <aside className="nearestClinicPanel" aria-label="Nearby clinics">
        <div className="nearestClinicPanelHeader">
          <h3>Nearby clinics</h3>
          {!clinicsLoading && !clinicsError && <span>{clinics.length}</span>}
        </div>
        <p className="nearestClinicPanelHint">Choose a clinic to show its route on the map.</p>
        {clinicsLoading && <p role="status">Finding nearby clinics…</p>}
        {clinicsError && <p role="alert">{clinicsError}</p>}
        {!clinicsLoading && !clinicsError && (clinics.length
          ? <ol className="nearestClinicList">
            {clinics.map((clinic, index) => (
              <li key={clinic.clinic_id} aria-current={selectedClinicId === String(clinic.clinic_id) ? 'location' : undefined}>
                <strong>{index + 1}. {clinic.clinic_name || `Clinic ${clinic.clinic_id}`}</strong>
                <span>{clinic.clinic_address} · {(clinic.distance_m / 1000).toFixed(1)} km</span>
                <button
                  type="button"
                  disabled={routeLoading}
                  onClick={() => void selectClinic(String(clinic.clinic_id))}
                >
                  {selectedClinicId === String(clinic.clinic_id) ? 'Show route' : 'Route here'}
                </button>
              </li>
            ))}
          </ol>
          : <p className="nearestClinicEmpty" role="status">No nearby clinics with mapped locations were found.</p>)}
      </aside>}
    </div>
    <p>Map data &copy; OpenStreetMap contributors.</p>
  </section>
}
