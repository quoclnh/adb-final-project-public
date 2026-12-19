'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, MapPin, UserRound } from 'lucide-react'
import { LocationMap } from './LocationMap'

type Props = {
  patientId: string
  onGoToProfile: () => void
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

type EmergencyLocation = {
  location_no: number
  emergency_address: string | null
  latitude: number | string | null
  longitude: number | string | null
}

type SavedLocation = {
  id: string
  markerType: 'current' | 'emergency'
  type: string
  name: string
  address: string | null
  latitude: number | string | null
  longitude: number | string | null
}

type ClinicRoute = {
  route: GeoJSON.LineString
  meters: number
  minutes: number
  road: boolean
}

function formatCoordinate(value: number | string | null) {
  if (value == null || value === '') return 'Not available'
  const coordinate = Number(value)
  return Number.isFinite(coordinate) ? coordinate.toFixed(6) : String(value)
}

function hasValidCoordinates(latitude: number | string | null, longitude: number | string | null) {
  if (latitude == null || latitude === '' || longitude == null || longitude === '') return false
  const lat = Number(latitude)
  const lng = Number(longitude)
  return Number.isFinite(lat) && lat >= -90 && lat <= 90
    && Number.isFinite(lng) && lng >= -180 && lng <= 180
}

export function PatientMap({patientId, onGoToProfile}: Props) {
  const [location, setLocation] = useState<PatientLocation | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedFunction, setSelectedFunction] = useState('my-locations')
  const [clinics, setClinics] = useState<NearbyClinic[]>([])
  const [bookedClinics, setBookedClinics] = useState<BookedClinic[]>([])
  const [appointmentFilter, setAppointmentFilter] = useState<AppointmentFilter>('upcoming')
  const [clinicsLoading, setClinicsLoading] = useState(false)
  const [clinicsError, setClinicsError] = useState('')
  const [selectedClinicId, setSelectedClinicId] = useState<string | null>(null)
  const [clinicRoute, setClinicRoute] = useState<ClinicRoute | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState('')
  const [emergencyLocations, setEmergencyLocations] = useState<EmergencyLocation[]>([])
  const [myLocationsLoading, setMyLocationsLoading] = useState(true)
  const [myLocationsError, setMyLocationsError] = useState('')
  const [selectedSavedLocationId, setSelectedSavedLocationId] = useState<string | null>('current')
  const clinicSearchController = useRef<AbortController | null>(null)
  const routeController = useRef<AbortController | null>(null)
  const savedLocationController = useRef<AbortController | null>(null)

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
    if (selectedFunction !== 'my-locations') return

    const controller = new AbortController()
    savedLocationController.current = controller
    fetch(`/api/patients/${patientId}/emergency-locations`, {signal: controller.signal})
      .then(async response => {
        const result = await response.json().catch(() => null)
        if (!response.ok) throw new Error(result?.error || 'Unable to load saved locations')
        return result as EmergencyLocation[]
      })
      .then(data => {
        setEmergencyLocations(data)
        setMyLocationsError('')
      })
      .catch(reason => {
        if (reason instanceof Error && reason.name !== 'AbortError') {
          setMyLocationsError(reason.message)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setMyLocationsLoading(false)
      })

    return () => controller.abort()
  }, [patientId, selectedFunction])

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
      savedLocationController.current?.abort()
    }
  }, [patientId])

  const handleFunctionChange = (value: string) => {
    if (value === selectedFunction) return
    setSelectedFunction(value)
    setClinics([])
    setBookedClinics([])
    setClinicsError('')
    setClinicsLoading(false)
    clinicSearchController.current?.abort()
    routeController.current?.abort()
    setSelectedClinicId(null)
    setSelectedSavedLocationId('current')
    setClinicRoute(null)
    setRouteError('')
    setRouteLoading(false)

    if (value === 'my-locations') {
      setEmergencyLocations([])
      setMyLocationsLoading(true)
      setMyLocationsError('')
    } else if (value === 'nearest-clinics' || value === 'booked-clinics') {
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
  const showingMyLocations = selectedFunction === 'my-locations'
  const savedLocations: SavedLocation[] = [
    {
      id: 'current',
      markerType: 'current',
      type: 'Current profile location',
      name: location.full_name || 'Current profile location',
      address: location.current_address,
      latitude: location.latitude,
      longitude: location.longitude,
    },
    ...emergencyLocations.map(item => ({
      id: `emergency-${item.location_no}`,
      markerType: 'emergency' as const,
      type: 'Emergency location',
      name: `Emergency location ${item.location_no}`,
      address: item.emergency_address,
      latitude: item.latitude,
      longitude: item.longitude,
    })),
  ]
  const selectedSavedLocation = savedLocations.find(item => item.id === selectedSavedLocationId)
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
  const savedMapLocations = savedLocations.flatMap(item => {
    if (!hasValidCoordinates(item.latitude, item.longitude)) return []
    return [{
      id: item.id,
      label: `${item.type}: ${item.name}`,
      latitude: Number(item.latitude),
      longitude: Number(item.longitude),
      markerType: item.markerType,
    }]
  })

  return <section className="panel patientMapPanel">
    {hasLocation
      ? <p className="mapCoordinates">
      </p>
      : <p role="status">No current location is saved for this patient.</p>}
    <div className="patientMapTabs" role="tablist" aria-label="Patient map tools">
      <button
        id="patient-map-locations-tab"
        type="button"
        role="tab"
        aria-selected={showingMyLocations}
        aria-controls="patient-map-tool-panel"
        className={`patientMapTab${showingMyLocations ? ' active' : ''}`}
        onClick={() => handleFunctionChange('my-locations')}
      >My locations</button>
      <button
        id="patient-map-nearby-tab"
        type="button"
        role="tab"
        aria-selected={showingClinics}
        aria-controls="patient-map-tool-panel"
        className={`patientMapTab${showingClinics ? ' active' : ''}`}
        onClick={() => handleFunctionChange('nearest-clinics')}
      >Nearby clinics</button>
      <button
        id="patient-map-booked-tab"
        type="button"
        role="tab"
        aria-selected={showingBookedClinics}
        aria-controls="patient-map-tool-panel"
        className={`patientMapTab${showingBookedClinics ? ' active' : ''}`}
        onClick={() => handleFunctionChange('booked-clinics')}
      >Booked clinics</button>
    </div>
    <div
      className={`patientMapLayout${showingClinics || showingBookedClinics || showingMyLocations ? ' withClinicPanel' : ''}`}
      id="patient-map-tool-panel"
      role="tabpanel"
      aria-labelledby={showingClinics
        ? 'patient-map-nearby-tab'
        : showingBookedClinics ? 'patient-map-booked-tab' : 'patient-map-locations-tab'}
      tabIndex={0}
    >
      <div className="patientMapColumn">
        <LocationMap
          key={`${patientId}-${location.latitude}-${location.longitude}`}
          latitude={location.latitude}
          longitude={location.longitude}
          interactive={false}
          locations={showingMyLocations
            ? savedMapLocations
            : showingClinics || showingBookedClinics
              ? mapLocations
            : undefined}
          selectedLocationId={showingMyLocations ? selectedSavedLocationId : selectedClinicId}
          fitAllLocations={showingMyLocations}
          showPatientMarker={!showingMyLocations}
          onSelectLocation={id => {
            if (showingMyLocations) setSelectedSavedLocationId(id)
            else if (showingBookedClinics) selectBookedClinic(id)
            else void selectClinic(id)
          }}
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
      {showingMyLocations && <aside className="nearestClinicPanel myLocationsPanel" aria-label="My saved locations">
        <div className="nearestClinicPanelHeader">
          <h3>My locations</h3>
          <span>{savedLocations.length}</span>
        </div>
        <button type="button" className="myLocationsProfileButton" onClick={onGoToProfile}>
          <UserRound size={16} aria-hidden="true"/> Go to My Profile <ArrowRight size={15} aria-hidden="true"/>
        </button>
        <p className="nearestClinicPanelHint">Choose a saved location to see its details. The current profile location is primary.</p>
        {myLocationsLoading && <p role="status">Loading your saved locations…</p>}
        {myLocationsError && <p role="alert">{myLocationsError}</p>}
        <div className="savedLocationList">
          {savedLocations.map(item => <button
            type="button"
            key={item.id}
            className={`savedLocationChoice ${item.markerType}${selectedSavedLocationId === item.id ? ' selected' : ''}`}
            aria-pressed={selectedSavedLocationId === item.id}
            onClick={() => setSelectedSavedLocationId(item.id)}
          >
            <span className="savedLocationMarker" aria-hidden="true"><MapPin size={16}/></span>
            <span className="savedLocationChoiceContent">
              <strong>{item.name}</strong>
              <small>{item.address || 'No address saved'}</small>
              <small className="savedLocationCoordinates">
                {formatCoordinate(item.latitude)} · {formatCoordinate(item.longitude)}
              </small>
              {item.markerType === 'current' && <span className="savedLocationPrimary">Primary location</span>}
            </span>
          </button>)}
        </div>
        {selectedSavedLocation && <section className="savedLocationDetails">
          <div className="savedLocationDetailsHeading">
            <h4>{selectedSavedLocation.name}</h4>
            {selectedSavedLocation.markerType === 'current' && <span className="savedLocationPrimary">Primary</span>}
          </div>
          <dl>
            <div><dt>Location type</dt><dd>{selectedSavedLocation.type}</dd></div>
            <div><dt>Name</dt><dd>{selectedSavedLocation.name}</dd></div>
            <div><dt>Address</dt><dd>{selectedSavedLocation.address || 'No address saved'}</dd></div>
            <div><dt>Latitude</dt><dd>{formatCoordinate(selectedSavedLocation.latitude)}</dd></div>
            <div><dt>Longitude</dt><dd>{formatCoordinate(selectedSavedLocation.longitude)}</dd></div>
          </dl>
          {!hasValidCoordinates(selectedSavedLocation.latitude, selectedSavedLocation.longitude)
            && <p className="savedLocationNoCoordinates">Coordinates are unavailable, so this location is not shown on the map.</p>}
        </section>}
      </aside>}
    </div>
    <p>Map data &copy; OpenStreetMap contributors.</p>
  </section>
}
