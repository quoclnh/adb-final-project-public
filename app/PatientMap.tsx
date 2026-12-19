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

type BookedAppointment = {
  appointment_id: number
  scheduled_start: string
  doctor_name: string
  status: string | null
}

type BookedClinic = {
  clinic_id: number
  clinic_name: string | null
  clinic_address: string
  latitude: number | null
  longitude: number | null
  appointments: BookedAppointment[]
}

type AppointmentFilter = 'upcoming' | 'completed' | 'all'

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
  const [bookedClinics, setBookedClinics] = useState<BookedClinic[]>([])
  const [appointmentFilter, setAppointmentFilter] = useState<AppointmentFilter>('upcoming')
  const [clinicsLoading, setClinicsLoading] = useState(false)
  const [clinicsError, setClinicsError] = useState('')
  const [selectedClinicId, setSelectedClinicId] = useState<string | null>(null)
  const [clinicRoute, setClinicRoute] = useState<ClinicRoute | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState('')
  const clinicSearchController = useRef<AbortController | null>(null)
  const routeController = useRef<AbortController | null>(null)

  const loadClinics = async (mode: 'nearest-clinics' | 'booked-clinics', filter: AppointmentFilter) => {
    clinicSearchController.current?.abort()
    const controller = new AbortController()
    clinicSearchController.current = controller
    setClinicsLoading(true)
    setClinicsError('')
    try {
      const url = mode === 'nearest-clinics'
        ? `/api/patients/${patientId}/nearby-clinics`
        : `/api/patients/${patientId}/booked-clinics?status=${filter}`
      const response = await fetch(url, {signal: controller.signal})
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || 'Unable to load clinics')
      }
      if (mode === 'nearest-clinics') setClinics(result as NearbyClinic[])
      else setBookedClinics(result as BookedClinic[])
    } catch (reason) {
      if (reason instanceof Error && reason.name !== 'AbortError') {
        setClinicsError(reason.message)
      }
    } finally {
      if (!controller.signal.aborted) setClinicsLoading(false)
    }
  }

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
    setBookedClinics([])
    setClinicsError('')
    setClinicsLoading(false)
    clinicSearchController.current?.abort()
    routeController.current?.abort()
    setSelectedClinicId(null)
    setClinicRoute(null)
    setRouteError('')
    setRouteLoading(false)

    if (value === 'nearest-clinics' || value === 'booked-clinics') {
      void loadClinics(value, appointmentFilter)
    }
  }

  const handleAppointmentFilterChange = (filter: AppointmentFilter) => {
    setAppointmentFilter(filter)
    setSelectedClinicId(null)
    setClinicRoute(null)
    setRouteError('')
    routeController.current?.abort()
    setRouteLoading(false)
    setBookedClinics([])
    void loadClinics('booked-clinics', filter)
  }

  const selectBookedClinic = (clinicId: string) => {
    setSelectedClinicId(clinicId)
    setClinicRoute(null)
    setRouteError('')
    routeController.current?.abort()
    setRouteLoading(false)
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
  const showingBookedClinics = selectedFunction === 'booked-clinics'
  const selectedBookedClinic = bookedClinics.find(clinic => String(clinic.clinic_id) === selectedClinicId)
  const routeClinic = clinics.find(clinic => String(clinic.clinic_id) === selectedClinicId)
    || selectedBookedClinic
  const mapLocations = showingBookedClinics
    ? bookedClinics.flatMap(clinic => clinic.latitude == null || clinic.longitude == null ? [] : [{
      id: String(clinic.clinic_id),
      label: clinic.clinic_name || `Clinic ${clinic.clinic_id}`,
      latitude: clinic.latitude,
      longitude: clinic.longitude,
      highlight: true,
    }])
    : clinics.map(clinic => ({
      id: String(clinic.clinic_id),
      label: clinic.clinic_name || `Clinic ${clinic.clinic_id}`,
      latitude: clinic.latitude,
      longitude: clinic.longitude,
      highlight: true,
    }))

  return <section className="panel patientMapPanel">
    <h2>Current location</h2>
    <p>{location.current_address || 'No pickup address is saved.'}</p>
    {hasLocation
      ? <p className="mapCoordinates">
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
        <option value="booked-clinics">Find my booked clinics</option>
      </select>
    </label>
    <div className={`patientMapLayout${showingClinics || showingBookedClinics ? ' withClinicPanel' : ''}`}>
      <div className="patientMapColumn">
        <LocationMap
          key={`${patientId}-${location.latitude}-${location.longitude}`}
          latitude={location.latitude}
          longitude={location.longitude}
          interactive={false}
          locations={showingClinics || showingBookedClinics
            ? mapLocations
            : undefined}
          selectedLocationId={selectedClinicId}
          onSelectLocation={id => showingBookedClinics ? selectBookedClinic(id) : void selectClinic(id)}
          route={clinicRoute?.route ?? null}
        />
        {routeLoading && <p role="status">Calculating route to clinic…</p>}
        {routeError && <p role="alert">{routeError}</p>}
        {clinicRoute && selectedClinicId && <p className="patientMapRouteSummary" role="status">
          Route to {routeClinic?.clinic_name || `Clinic ${selectedClinicId}`}:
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
      {showingBookedClinics && <aside className="nearestClinicPanel bookedClinicPanel" aria-label="Booked clinics">
        <div className="nearestClinicPanelHeader">
          <h3>Booked clinics</h3>
          {!clinicsLoading && !clinicsError && <span>{bookedClinics.length}</span>}
        </div>
        <label className="bookedClinicFilter">Appointments
          <select value={appointmentFilter} onChange={event => {
            const filter = event.target.value
            if (filter === 'upcoming' || filter === 'completed' || filter === 'all') {
              handleAppointmentFilterChange(filter)
            }
          }}>
            <option value="upcoming">Upcoming</option>
            <option value="completed">Completed</option>
            <option value="all">All appointments</option>
          </select>
        </label>
        <p className="nearestClinicPanelHint">Select a clinic to review its appointments and get directions.</p>
        {clinicsLoading && <p role="status">Loading your booked clinics…</p>}
        {clinicsError && <p role="alert">{clinicsError}</p>}
        {!clinicsLoading && !clinicsError && (bookedClinics.length
          ? <div className="bookedClinicList">
            {bookedClinics.map(clinic => <button
              type="button"
              key={clinic.clinic_id}
              className={`bookedClinicChoice${selectedClinicId === String(clinic.clinic_id) ? ' selected' : ''}`}
              aria-pressed={selectedClinicId === String(clinic.clinic_id)}
              onClick={() => selectBookedClinic(String(clinic.clinic_id))}
            >
              <strong>{clinic.clinic_name || `Clinic ${clinic.clinic_id}`}</strong>
              <span>{clinic.appointments.length} appointment{clinic.appointments.length === 1 ? '' : 's'}</span>
              <small>{clinic.clinic_address}</small>
            </button>)}
          </div>
          : <p className="nearestClinicEmpty" role="status">No clinics match this appointment filter.</p>)}
        {selectedBookedClinic && <section className="bookedClinicDetail">
          <h4>{selectedBookedClinic.clinic_name || `Clinic ${selectedBookedClinic.clinic_id}`}</h4>
          <p>{selectedBookedClinic.clinic_address}</p>
          {selectedBookedClinic.latitude == null || selectedBookedClinic.longitude == null
            ? <p className="bookedClinicNotice">This clinic does not have a map location saved.</p>
            : <button
              type="button"
              className="bookedClinicRouteButton"
              disabled={routeLoading || !hasLocation}
              onClick={() => void selectClinic(String(selectedBookedClinic.clinic_id))}
            >
              Route here
            </button>}
          {!hasLocation && <p className="bookedClinicNotice">Save your current location to get directions.</p>}
          <div className="bookedAppointmentList">
            {selectedBookedClinic.appointments.map(appointment => (
              <article className="bookedAppointmentCard" key={appointment.appointment_id}>
                <strong>{new Date(appointment.scheduled_start.replace(' ', 'T')).toLocaleString()}</strong>
                <span>Doctor: {appointment.doctor_name}</span>
                <span className={`bookedAppointmentStatus ${appointment.status === 'completed' ? 'completed' : appointment.status === 'cancelled' ? 'cancelled' : ''}`}>
                  {appointment.status || 'Status unavailable'}
                </span>
              </article>
            ))}
          </div>
        </section>}
      </aside>}
    </div>
    <p>Map data &copy; OpenStreetMap contributors.</p>
  </section>
}
