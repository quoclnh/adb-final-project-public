'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { CalendarDays, CalendarX2, Camera, CarFront, Check, ChevronDown, Hospital, MapPin, Pencil, RefreshCw, Stethoscope } from 'lucide-react'
import { LocationMap } from './LocationMap'
import { CareRouteMap, type RouteLeg } from './CareRouteMap'
import { RouteProposalMap, type RoutePoint, type SuggestedRouteLeg } from './RouteProposalMap'
import {
  MAX_EVIDENCE_FILE_SIZE_BYTES,
  MAX_EVIDENCE_FILE_SIZE_MB,
  MAX_EVIDENCE_FILES,
  MAX_EVIDENCE_TOTAL_SIZE_BYTES,
  MAX_EVIDENCE_TOTAL_SIZE_MB,
} from '@/lib/evidence-limits'
import { OnlineConsultationFields, emptyOnlineConsultation, onlineConsultationProblems, type OnlineConsultationValue } from './OnlineConsultationFields'
import './care-operations.css'

type PickupLocation = {
  id: string
  label: string
  address: string
  latitude: number
  longitude: number
}

type Props = {
  role: 'Patient' | 'Doctor' | 'Manager'
  page: string
  actor: number
  revision: number
  refresh: () => void
  notify: (message: string) => void
}

type Appointment = {
  appointment_id: number
  status: string

  requested_start?: string
  requested_end?: string
  scheduled_start?: string
  scheduled_end?: string
  symptoms?: string | null
  request_symptoms?: string | null
  appointment_type?: string | null
  cancelled_by_role?: string | null
  cancel_reason?: string | null
  cancelled_at?: string | null
  identity_document_type?: string | null
  documents_verified?: boolean | null
  request_files?: Array<{ file_no: number; file_kind: string; content_type: string }> | null
  pickup_address?: string | null
  patient_address?: string | null
  pickup_location_geojson?: string | null
  patient_location_geojson?: string | null
  route_legs?: RouteLeg[]
  patient_id: number
  patient_name: string
  doctor_id: number | null
  doctor_name: string | null
  clinic_id?: number | null
  clinic_address?: string | null
  patrol_car_id: number | null
  priority?: number
}
type CandidateDoctor = {
  doctor_id: number
  doctor_name: string
  clinic_id: number
  clinic_address: string
  area_id: number
}
type CandidateCar = {
  patrol_car_id: number
  crew_member_id: number
  crew_member_name: string
  area_id: number
  distance_to_patient_m: number
  car_location_geojson: string
}
type AssignmentChange = {
  assignment_change_id: number
  previous_doctor_name: string | null
  new_doctor_name: string | null
  previous_patrol_car_id: number | null
  new_patrol_car_id: number | null
  changed_at: string
}
type TrafficIncident = {
  condition_id: number
  condition_type: string
  is_closed: boolean
  travel_time: string | null
  start_time: string
  end_time: string | null
  leg_order: number
  distance_to_route_m: number
}
type Details = {
  appointment: Appointment | null
  doctors: CandidateDoctor[]
  cars: CandidateCar[]
  replacementDoctors: CandidateDoctor[]
  replacementCars: CandidateCar[]
  history: AssignmentChange[]
  routes: RouteLeg[]
  routeIncidents: TrafficIncident[]
}

type RoutePreview = {
  points: RoutePoint[]
  legs: SuggestedRouteLeg[]
  route_options: Array<{
    id: 'fastest' | 'second-best' | 'third-best' | 'avoid-disruptions'
    label: string
    legs: SuggestedRouteLeg[]
  }>
}

const emptyDetails: Details = {
  appointment: null,
  doctors: [],
  cars: [],
  replacementDoctors: [],
  replacementCars: [],
  history: [],
  routes: [],
  routeIncidents: [],
}

function localDateTime(value = new Date()) {
  const date = new Date(value.getTime() - value.getTimezoneOffset() * 60000)
  return date.toISOString().slice(0, 16)
}

function slotStart(appointment: Appointment) {
  return appointment.scheduled_start || appointment.requested_start || ''
}

function slotEnd(appointment: Appointment) {
  return appointment.scheduled_end || appointment.requested_end || ''
}

async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error || 'Care Operations request failed.')
  return data
}

function formattedSlot(start?: string, end?: string) {
  if (!start) return 'Time not set'
  return `${start.replace('T', ' ').slice(0, 16)}${end ? ` – ${end.replace('T', ' ').slice(11, 16)}` : ''}`
}

// Requests can be made from today up to one year ahead
function requestDateBounds() {
  const today = new Date()
  const last = new Date(today)
  last.setFullYear(today.getFullYear() + 1)
  return { min: dayKey(today), max: dayKey(last) }
}

function dayKey(value: Date) {
  const year = value.getFullYear()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function CareOperationsWorkspace({ role, page, actor, revision, refresh, notify }: Props) {
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [consultationPage, setConsultationPage] = useState(1)
  const [consultationTotal, setConsultationTotal] = useState(0)
  const [consultationTotalPages, setConsultationTotalPages] = useState(1)
  const [appointmentSearch, setAppointmentSearch] = useState('')
  const [includePastAppointments, setIncludePastAppointments] = useState(false)
  const [includeCompletedAppointments, setIncludeCompletedAppointments] = useState(false)
  const [details, setDetails] = useState<Details>(emptyDetails)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [expandedAppointmentId, setExpandedAppointmentId] = useState<number | null>(null)
  const selectedIdRef = useRef<number | null>(selectedId)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // a success message disappears by itself after 4 seconds
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  // and when the user moves to another page
  useEffect(() => { setNotice('') }, [page])
  const [appointmentType, setAppointmentType] = useState<'Online consultation' | 'Clinic pickup'>('Online consultation')
  const [symptoms, setSymptoms] = useState('')
  const [pickupAddress, setPickupAddress] = useState('')
  const [isPickupAddressEditable, setIsPickupAddressEditable] = useState(false)
  const pickupAddressInputRef = useRef<HTMLInputElement>(null)
  const [start, setStart] = useState('')
  const [requestDate, setRequestDate] = useState('')
  const [latitude, setLatitude] = useState<number | null>(null)
  const [longitude, setLongitude] = useState<number | null>(null)
  const [pickupLocations, setPickupLocations] = useState<PickupLocation[]>([])
  const [selectedPickupLocationId, setSelectedPickupLocationId] = useState<string | null>(null)
  const [pickupLocationsLoading, setPickupLocationsLoading] = useState(false)
  const [submissionKey, setSubmissionKey] = useState('')
  const [onlineConsultation, setOnlineConsultation] = useState<OnlineConsultationValue>(emptyOnlineConsultation)
  const [requestProblems, setRequestProblems] = useState<string[]>([])
  const [cancelId, setCancelId] = useState<number | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [documentsVerified, setDocumentsVerified] = useState(false)
  // read the clock after the page loads, not while the page is prerendered
  const [dateBounds, setDateBounds] = useState<{ min: string; max: string } | null>(null)
  const [currentTime, setCurrentTime] = useState<number | null>(null)
  useEffect(() => {
    setDateBounds(requestDateBounds())
    const timer = window.setTimeout(() => setCurrentTime(Date.now()), 0)
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 60_000)
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(interval)
    }
  }, [])
  const [priority, setPriority] = useState(3)
  const [doctorChoice, setDoctorChoice] = useState('')
  const [carChoice, setCarChoice] = useState('')
  const [routePlanId, setRoutePlanId] = useState<number | null>(null)
  const [routePreview, setRoutePreview] = useState<{ appointmentId: number; data: RoutePreview } | null>(null)
  const [routeChoiceId, setRouteChoiceId] = useState<RoutePreview['route_options'][number]['id'] | null>(null)
  const [routeAppointmentIdSearch, setRouteAppointmentIdSearch] = useState('')
  const [routeAppointmentSearchMessage, setRouteAppointmentSearchMessage] = useState('')
  const [routing, setRouting] = useState(false)
  const [diagnosis, setDiagnosis] = useState('')
  const [treatment, setTreatment] = useState('')
  const [isSecret, setIsSecret] = useState(false)
  const [secretReason, setSecretReason] = useState('')
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([])
  const [recordingConsentConfirmed, setRecordingConsentConfirmed] = useState(false)

  const roleUrl = useMemo(() => {
    const query = new URLSearchParams({ role })
    if (role !== 'Manager') query.set('actor', String(actor))
    if (role === 'Manager' && page === 'Traffic and route disruption') query.set('routeable', '1')
    if (role === 'Doctor' && page === 'Consultation') {
      query.set('page', String(consultationPage))
      if (appointmentSearch.trim()) query.set('appointmentId', appointmentSearch.trim())
      if (includePastAppointments) query.set('includePast', '1')
      if (includeCompletedAppointments) query.set('includeCompleted', '1')
    }
    return `/api/care-operations?${query.toString()}`
  }, [role, actor, page, consultationPage, appointmentSearch, includePastAppointments, includeCompletedAppointments])
  const consultationPageNumbers = Array.from(new Set([
    1, 2, 3,
    consultationPage - 1,
    consultationPage,
    consultationPage + 1,
    consultationTotalPages,
  ])).filter(pageNumber => pageNumber >= 1 && pageNumber <= consultationTotalPages).sort((a, b) => a - b)

  useEffect(() => {
    setRequestDate(dayKey(new Date()))
  }, [])

  useEffect(() => {
    if (role !== 'Patient' || page !== 'Request appointment') return
    const controller = new AbortController()

    Promise.resolve().then(() => {
      if (controller.signal.aborted) return null
      setPickupLocationsLoading(true)
      setPickupLocations([])
      setSelectedPickupLocationId(null)
      setPickupAddress('')
      setIsPickupAddressEditable(false)
      setLatitude(null)
      setLongitude(null)
      return Promise.all([
        requestJson(`/api/patients/${actor}/profile`, {signal: controller.signal}),
        requestJson(`/api/patients/${actor}/emergency-locations`, {signal: controller.signal}),
      ])
    }).then(result => {
      if (!result || controller.signal.aborted) return
      const [profile, emergencyLocations] = result
      const options: PickupLocation[] = []
      const currentLat = profile.latitude == null ? null : Number(profile.latitude)
      const currentLng = profile.longitude == null ? null : Number(profile.longitude)
      if (currentLat !== null && currentLng !== null
        && Number.isFinite(currentLat) && Number.isFinite(currentLng)
        && currentLat >= -90 && currentLat <= 90 && currentLng >= -180 && currentLng <= 180) {
        options.push({
          id: 'current',
          label: 'Current location',
          address: profile.current_address?.trim() || 'Current profile location',
          latitude: currentLat,
          longitude: currentLng,
        })
      }

      for (const item of emergencyLocations as Array<{location_no: number; latitude: number | string; longitude: number | string; emergency_address: string | null}>) {
        const lat = Number(item.latitude)
        const lng = Number(item.longitude)
        if (!Number.isInteger(Number(item.location_no)) || !Number.isFinite(lat) || !Number.isFinite(lng)
          || lat < -90 || lat > 90 || lng < -180 || lng > 180) continue
        options.push({
          id: `emergency-${item.location_no}`,
          label: `Emergency location ${item.location_no}`,
          address: item.emergency_address?.trim() || `Emergency location ${item.location_no}`,
          latitude: lat,
          longitude: lng,
        })
      }

      setPickupLocations(options)
      const first = options[0]
      if (first) {
        setSelectedPickupLocationId(first.id)
        setPickupAddress(first.address)
        setLatitude(first.latitude)
        setLongitude(first.longitude)
        setError('')
      } else {
        setError('No saved pickup locations are available. Add a current location or emergency location in your profile first.')
      }
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Unable to load your saved pickup locations.')
    }).finally(() => {
      if (!controller.signal.aborted) setPickupLocationsLoading(false)
    })
    return () => controller.abort()
  }, [role, page, actor])

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await requestJson(roleUrl, signal ? { signal } : undefined)
      setError('')
      const loadedAppointments: Appointment[] = data.appointments || []
      if (role === 'Doctor' && page === 'Consultation') {
        const totalPages = data.totalPages || 1
        setConsultationTotal(data.total || 0)
        setConsultationTotalPages(totalPages)
        if (consultationPage > totalPages) {
          setConsultationPage(totalPages)
          return
        }
      }
      setAppointments(loadedAppointments)
      if (role === 'Manager' && page === 'Traffic and route disruption') {
        const current = loadedAppointments.find(appointment => appointment.appointment_id === selectedIdRef.current)
        setSelectedId(current?.appointment_id || loadedAppointments[0]?.appointment_id || null)
      }
      if (role === 'Doctor') {
        const current = loadedAppointments.find((appointment: Appointment) =>
          appointment.appointment_id === selectedIdRef.current && appointment.status === 'scheduled',
        )
        const selected = current || loadedAppointments.find((appointment: Appointment) => appointment.status === 'scheduled')
        setSelectedId(selected?.appointment_id || null)
        if (selected) {
          setSymptoms(selected.symptoms || selected.request_symptoms || '')
        }
      }
    } catch (reason) {
      if (signal?.aborted) return
      setAppointments([])
      setError(reason instanceof Error ? reason.message : 'Unable to load Care Operations data.')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [roleUrl, role, page, consultationPage])

  useEffect(() => {
    if (role === 'Manager' && page === 'Pickup dispatch') return
    const controller = new AbortController()
    const timer = window.setTimeout(() => void load(controller.signal), 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [load, revision, page, role])

  useEffect(() => {
    if (role !== 'Manager' || !selectedId || page === 'Pickup dispatch') return
    const controller = new AbortController()
    const purpose = page === 'Resource availability' ? '&purpose=replacements' : ''
    requestJson(`/api/care-operations?role=Manager&appointmentId=${selectedId}${purpose}`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return
        setError('')
        setDetails(data)
        const appointment = data.appointment as Appointment | null
        setPriority(appointment?.priority || 3)
        const replacementDoctor = data.doctors.find((doctor: CandidateDoctor) => doctor.doctor_id !== appointment?.doctor_id)
        const replacementCar = data.cars.find((car: CandidateCar) => car.patrol_car_id !== appointment?.patrol_car_id)
        setDoctorChoice(String(
          page === 'Resource availability'
            ? replacementDoctor?.doctor_id || appointment?.doctor_id || data.doctors[0]?.doctor_id || ''
            : appointment?.doctor_id || data.doctors[0]?.doctor_id || '',
        ))
        setCarChoice(String(
          page === 'Resource availability'
            ? replacementCar?.patrol_car_id || appointment?.patrol_car_id || data.cars[0]?.patrol_car_id || ''
            : appointment?.patrol_car_id || data.cars[0]?.patrol_car_id || '',
        ))
        const editablePlan = (data.routes as RouteLeg[]).find(route => route.plan_status === 'proposed')
        setRoutePlanId(editablePlan?.route_plan_id || null)
      })
      .catch(reason => {
        if (!controller.signal.aborted) {
          setDetails(emptyDetails)
          setError(reason instanceof Error ? reason.message : 'Unable to load appointment details.')
        }
      })
    return () => controller.abort()
  }, [role, selectedId, revision, page])

  const selected = appointments.find(appointment => appointment.appointment_id === selectedId)
  const managerDetail = selectedId && details.appointment?.appointment_id === selectedId
    ? details.appointment
    : null
  const assignedCarCandidate = details.cars.find(car => car.patrol_car_id === managerDetail?.patrol_car_id)
  const request = useCallback(async (
    action: string,
    values: Record<string, unknown>,
    files: File[] = [],
    consentConfirmed = false,
    namedFiles: Record<string, File | null> = {},
  ) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const payload = { role, actor, action, ...values }
      let body: BodyInit
      let headers: HeadersInit | undefined
      const named = Object.entries(namedFiles).filter((entry): entry is [string, File] => entry[1] != null)
      if (files.length || named.length) {
        const formData = new FormData()
        for (const [key, value] of Object.entries(payload)) {
          formData.append(key, value == null ? '' : String(value))
        }
        if (files.length) formData.append('recordingConsentConfirmed', String(consentConfirmed))
        for (const file of files) formData.append('evidence', file)
        for (const [key, file] of named) formData.append(key, file)
        body = formData
      } else {
        headers = { 'Content-Type': 'application/json' }
        body = JSON.stringify(payload)
      }
      await requestJson('/api/care-operations', {
        method: 'POST',
        headers,
        body,
      })
      setNotice('Saved successfully.')
      refresh()
      await load()
      notify('Care Operations updated')
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save changes.')
      return false
    } finally {
      setBusy(false)
    }
  }, [role, actor, refresh, load, notify])

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const isOnline = appointmentType === 'Online consultation'
    // An online consultation uses the saved current location for clinic comparison
    const location = isOnline
      ? pickupLocations.find(item => item.id === 'current')
      : pickupLocations.find(item => item.id === selectedPickupLocationId)
    const problems: string[] = []
    if (!symptoms.trim()) problems.push('Symptoms')
    if (!start) {
      problems.push('Date and time')
    } else {
      const bounds = requestDateBounds()
      const chosen = new Date(start)
      if (Number.isNaN(chosen.getTime()) || currentTime === null || chosen.getTime() <= currentTime
        || start.slice(0, 10) < bounds.min || start.slice(0, 10) > bounds.max) {
        problems.push(`Date and time must be later than now and no later than ${bounds.max}`)
      }
    }
    if (!location) {
      problems.push(isOnline
        ? 'A current location in your patient profile'
        : 'Pickup location')
    } else if (!isOnline && !pickupAddress.trim()) {
      problems.push('Pickup address')
    }
    if (isOnline) problems.push(...onlineConsultationProblems(onlineConsultation))
    setRequestProblems(problems)
    if (problems.length || !location || !start) return
    const requestedStart = new Date(start)
    const requestedEnd = new Date(requestedStart.getTime() + 30 * 60000)
    const requestKey = submissionKey || crypto.randomUUID()
    setSubmissionKey(requestKey)
    const saved = await request('request', {
      appointmentType,
      symptoms,
      pickupAddress: isOnline ? location.address : pickupAddress,
      latitude: isOnline ? location.latitude : latitude,
      longitude: isOnline ? location.longitude : longitude,
      start: localDateTime(requestedStart),
      end: localDateTime(requestedEnd),
      submissionKey: requestKey,
      ...(isOnline ? {
        identityDocumentType: onlineConsultation.documentType,
        telemedicineConsent: onlineConsultation.consentAnswer,
      } : {}),
    }, [], false, isOnline ? {
      symptomPicture: onlineConsultation.symptomPicture,
      symptomVideo: onlineConsultation.symptomVideo,
      identityDocument: onlineConsultation.identityDocument,
      faceImage: onlineConsultation.faceImage,
    } : {})
    if (saved) {
      setAppointmentType('Online consultation')
      setSymptoms('')
      setStart('')
      setSubmissionKey('')
      setOnlineConsultation(emptyOnlineConsultation)
      setRequestProblems([])
      setNotice('Request submitted. You can follow it under My appointment.')
    }
  }

  async function findOptimalRoutes() {
    if (!selectedId) return
    setRouting(true)
    setError('')
    setNotice('')
    setRoutePreview(null)
    setRouteChoiceId(null)
    try {
      const data = await requestJson(`/api/appointments/${selectedId}/map?includeOptions=1`) as RoutePreview
      if (!Array.isArray(data.points) || !Array.isArray(data.route_options)
        || !data.route_options.length || data.route_options.some(option => option.legs.length !== 2)) {
        throw new Error('The routing engine could not provide both route legs for this appointment.')
      }
      setRoutePreview({ appointmentId: selectedId, data })
      setRouteChoiceId(data.route_options.find(option => option.id === 'fastest')?.id || data.route_options[0].id)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to calculate the optimal routes.')
    } finally {
      setRouting(false)
    }
  }

  async function saveSelectedRoute() {
    const preview = routePreview
    const selectedOption = preview?.data.route_options.find(option => option.id === routeChoiceId)
    if (!preview || preview.appointmentId !== selectedId || !selectedOption || !managerDetail) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      let planId = routePlanId
      if (!planId) {
        const plan = await requestJson('/api/care-operations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role, actor, action: 'route-plan', appointmentId: managerDetail.appointment_id }),
        })
        if (!Number.isSafeInteger(plan?.route_plan_id) || plan.route_plan_id < 1) {
          throw new Error('The route proposal could not be created.')
        }
        planId = plan.route_plan_id
        setRoutePlanId(planId)
      }

      for (const leg of selectedOption.legs) {
        const legOrder = leg.from === 'car' ? 1 : 2
        await requestJson('/api/care-operations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            actor,
            action: 'route-leg',
            appointmentId: managerDetail.appointment_id,
            routePlanId: planId,
            legOrder,
            path: leg.geojson,
            distance: leg.meters,
            travelTime: `${String(Math.floor(leg.minutes / 60)).padStart(2, '0')}:${String(leg.minutes % 60).padStart(2, '0')}:00`,
          }),
        })
      }

      setNotice('The selected optimized route has been saved as a proposal. Review it before approval.')
      refresh()
      await load()
      notify('Route proposal saved')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save the selected route proposal.')
    } finally {
      setBusy(false)
    }
  }

  if (role === 'Patient') {
    if (page === 'Request appointment') return <div className="careOperationsStack">
      <section className="panel form careOperationsForm">
        <form className="form" noValidate onSubmit={submitRequest}>
          <fieldset className="appointmentTypeField">
            <legend>Appointment type</legend>
            <div className="appointmentTypeCards">
              <label className={`appointmentTypeCard${appointmentType === 'Online consultation' ? ' selected' : ''}`}>
                <input
                  type="radio"
                  name="appointmentType"
                  value="Online consultation"
                  required
                  checked={appointmentType === 'Online consultation'}
                  onChange={() => setAppointmentType('Online consultation')}
                />
                <span className="appointmentTypeIcon appointmentTypeIconOnline" aria-hidden="true">
                  <Camera size={21} strokeWidth={1.8}/>
                </span>
                <span className="appointmentTypeCardContent">
                  <strong>Online consultation</strong>
                  <span>Speak with a clinician remotely.</span>
                </span>
              </label>
              <label className={`appointmentTypeCard${appointmentType === 'Clinic pickup' ? ' selected' : ''}`}>
                <input
                  type="radio"
                  name="appointmentType"
                  value="Clinic pickup"
                  required
                  checked={appointmentType === 'Clinic pickup'}
                  onChange={() => setAppointmentType('Clinic pickup')}
                />
                <span className="appointmentTypeIcon appointmentTypeIconClinic" aria-hidden="true">
                  <Hospital size={21} strokeWidth={1.8}/>
                </span>
                <span className="appointmentTypeCardContent">
                  <strong>Clinic pickup</strong>
                  <span>Arrange care at a nearby clinic.</span>
                </span>
              </label>
            </div>
          </fieldset>
          <label>Symptoms<textarea required maxLength={4000} value={symptoms} onChange={event => setSymptoms(event.target.value)} placeholder="Describe what you are experiencing."/></label>
          <div className="requestedSlotGrid">
            <label className="requestedDateField">
              Date
              <input
                aria-label="Requested date"
                required
                type="date"
                min={dateBounds?.min}
                max={dateBounds?.max}
                value={requestDate}
                onChange={event => {
                  setRequestDate(event.target.value)
                  setStart('')
                }}
              />
            </label>
            <div className="requestedTimeField">
              <strong className="fieldLabel">Time</strong>
              {requestDate && <>
                <div className="requestedTimeOptions">
                {Array.from({length: 16}, (_, timeIndex) => {
                  const totalMinutes = 9 * 60 + timeIndex * 30
                  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, '0')
                  const minutes = String(totalMinutes % 60).padStart(2, '0')
                  const time = `${hours}:${minutes}`
                  const value = `${requestDate}T${time}`
                  // a slot that has already started today cannot be chosen
                  const past = currentTime === null || new Date(value).getTime() <= currentTime
                  return <button
                    type="button"
                    key={value}
                    disabled={past}
                    title={past ? 'This time has passed' : undefined}
                    aria-pressed={start === value}
                    onClick={() => setStart(value)}
                  >{time}</button>
                })}
                </div>
              </>}
            </div>
            {start ? <div className="requestedTimeSummary">
              <CalendarDays size={21} aria-hidden="true"/>
              <span>
                <strong>Selected slot</strong>
                <span>{start.replace('T', ' · ')}</span>
              </span>
            </div> : null}
          </div>
          {appointmentType === 'Online consultation'
            ? <OnlineConsultationFields value={onlineConsultation} onChange={setOnlineConsultation}/>
            : <div className="pickupLocationPicker">
            <div className="pickupDetailsRow">
              <div className="pickupLocationField">
                <label htmlFor="pickup-location-select">Pickup location</label>
                {pickupLocationsLoading
                  ? <p role="status">Loading your saved locations…</p>
                  : pickupLocations.length
                    ? <select id="pickup-location-select" required value={selectedPickupLocationId || ''} onChange={event => {
                      const location = pickupLocations.find(item => item.id === event.target.value)
                      if (!location) return
                      setSelectedPickupLocationId(location.id)
                      setPickupAddress(location.address)
                      setIsPickupAddressEditable(false)
                      setLatitude(location.latitude)
                      setLongitude(location.longitude)
                    }}>
                      {pickupLocations.map(location => <option key={location.id} value={location.id}>{location.label}</option>)}
                    </select>
                    : <p className="pickupLocationEmpty">No saved locations found. Add a current or emergency location in your patient profile.</p>}
              </div>
              <div className="pickupAddressField">
                <label htmlFor="pickup-address">Pickup address</label>
                <div className="pickupAddressControl">
                  <input
                    ref={pickupAddressInputRef}
                    id="pickup-address"
                    type="text"
                    required
                    maxLength={500}
                    value={pickupAddress}
                    readOnly={!isPickupAddressEditable}
                    placeholder="Choose a saved pickup location"
                    onChange={event => setPickupAddress(event.target.value)}
                  />
                  <button
                    type="button"
                    className="pickupAddressEdit"
                    aria-label={isPickupAddressEditable ? 'Save pickup address edit' : 'Edit pickup address'}
                    title={isPickupAddressEditable ? 'Save address' : 'Edit address'}
                    onClick={() => {
                      setIsPickupAddressEditable(!isPickupAddressEditable)
                      pickupAddressInputRef.current?.focus()
                    }}
                  >
                    {isPickupAddressEditable ? <Check size={18} aria-hidden="true"/> : <Pencil size={18} aria-hidden="true"/>}
                  </button>
                </div>
              </div>
            </div>
            <LocationMap latitude={latitude} longitude={longitude} interactive={false}
              locations={pickupLocations} selectedLocationId={selectedPickupLocationId}
              onSelectLocation={id => {
                const location = pickupLocations.find(item => item.id === id)
                if (!location) return
                setSelectedPickupLocationId(location.id)
                setPickupAddress(location.address)
                setIsPickupAddressEditable(false)
                setLatitude(location.latitude)
                setLongitude(location.longitude)
              }}/>
          </div>}
          {requestProblems.length > 0 &&
            <div role="alert" style={{ border: '1px solid #fecaca', background: '#fef2f2', color: '#991b1b', borderRadius: 10, padding: '10px 14px' }}>
              <b>Please complete these required fields:</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                {requestProblems.map(problem => <li key={problem}>{problem}</li>)}
              </ul>
            </div>}
          <button className="primary" disabled={busy || pickupLocationsLoading}>{busy ? 'Submitting…' : 'Submit request'}</button>
        </form>
      </section>
      <CareOperationsFeedback error={error} notice={notice}/>
    </div>

    return <div className="careOperationsStack">
      <section className="panel">
        <div className="panelTitle">
          <div>
            <h2>My appointments ({appointments.length})</h2>
          </div>
          <button type="button" className="careOperationsRefresh" aria-label="Refresh appointments" title="Refresh appointments" onClick={() => void load()}>
            <RefreshCw size={17} aria-hidden="true"/>
          </button>
        </div>
        {loading && <p role="status">Loading your appointments…</p>}
        {!loading && appointments.length === 0 && <p>No appointment requests yet.</p>}
        {appointments.map(appointment => {
          const expanded = expandedAppointmentId === appointment.appointment_id
          const appointmentStart = new Date(slotStart(appointment)).getTime()
          const canCancel = ['init', 'scheduled'].includes(appointment.status)
            && Number.isFinite(appointmentStart)
            && currentTime !== null
            && appointmentStart > currentTime
          return <div className="careOperationsAppointment" key={appointment.appointment_id}>
            <div className="careOperationsAppointmentHeading">
              <div>
                <strong>Appointment #{appointment.appointment_id}</strong>
                <span className={`careOperationsStatus status-${appointment.status}`}>{appointment.status}</span>
              </div>
              <div className="careOperationsAppointmentActions">
                {canCancel && <button
                  type="button"
                  className="careOperationsCancelIcon"
                  aria-label="Cancel appointment"
                  title="Cancel appointment"
                  onClick={() => {
                    setExpandedAppointmentId(appointment.appointment_id)
                    setCancelId(appointment.appointment_id)
                    if (cancelId !== appointment.appointment_id) setCancelReason('')
                  }}
                >
                  <CalendarX2 size={18} aria-hidden="true"/>
                </button>}
                <button
                  type="button"
                  className="careOperationsExpand"
                  aria-label={expanded ? 'Show less appointment information' : 'Show more appointment information'}
                  aria-expanded={expanded}
                  aria-controls={`appointment-details-${appointment.appointment_id}`}
                  title={expanded ? 'Show less' : 'Show more'}
                  onClick={() => setExpandedAppointmentId(expanded ? null : appointment.appointment_id)}
                >
                  <ChevronDown size={19} aria-hidden="true"/>
                </button>
              </div>
            </div>
            <p className="careOperationsBasicInfo">Appointment type: {appointment.appointment_type || 'Not set'}</p>
            <p className="careOperationsBasicInfo">{formattedSlot(slotStart(appointment), slotEnd(appointment))}</p>
            {expanded && <div className="careOperationsExpandedDetails" id={`appointment-details-${appointment.appointment_id}`}>
              <AppointmentExpandedDetails appointment={appointment}/>
              {appointment.status === 'cancelled' && appointment.cancel_reason &&
                <section className="careOperationsDetailGroup careOperationsCancellationInfo">
                  <h3>Cancellation</h3>
                  <p><b>Cancelled by {appointment.cancelled_by_role === 'Manager' ? 'the manager' : 'you'}</b>
                    {appointment.cancelled_at ? ` on ${appointment.cancelled_at}` : ''}: {appointment.cancel_reason}</p>
                </section>}
              {canCancel && cancelId === appointment.appointment_id &&
                <section className="careOperationsDetailGroup careOperationsCancelSection">
                  <h3>Cancel appointment</h3>
                  <form className="form careOperationsCancelForm" onSubmit={async event => {
                    event.preventDefault()
                    if (cancelReason.trim().length < 3) return setError('Write a cancellation reason of at least 3 characters.')
                    const saved = await request('cancel', { appointmentId: appointment.appointment_id, reason: cancelReason.trim() })
                    if (saved) { setCancelId(null); setCancelReason(''); setNotice('Appointment cancelled.') }
                  }}>
                    <label>Reason for cancelling<textarea required minLength={3} maxLength={1000} value={cancelReason}
                      onChange={event => setCancelReason(event.target.value)} placeholder="Tell us why you cancel this appointment."/></label>
                    <div className="careOperationsCancelActions">
                      <button className="primary" disabled={busy}>{busy ? 'Cancelling…' : 'Confirm cancel'}</button>
                      <button type="button" onClick={() => { setCancelId(null); setCancelReason('') }}>Keep appointment</button>
                    </div>
                  </form>
                </section>}
            </div>}
          </div>
        })}
      </section>
      <CareOperationsFeedback error={error} notice={notice}/>
    </div>
  }

  if (role === 'Doctor' && page === 'Consultation') {
    return <div className="careOperationsStack">
      <section className="panel">
        <div className="panelTitle">
        <div>
          <h2>Assigned appointments <span className="careOperationsCount">{consultationTotal}</span></h2>
          <p className="careOperationsPanelSubtitle">Select a visit to review its details and start a consultation.</p>
        </div>
          {page === 'Consultation' && <div className="consultationFilters">
            <label>
              <input
                type="checkbox"
                checked={includePastAppointments}
                onChange={event => {
                  setIncludePastAppointments(event.target.checked)
                  setConsultationPage(1)
                  setLoading(true)
                }}
              />
              Include past appointments
            </label>
            <label>
              <input
                type="checkbox"
                checked={includeCompletedAppointments}
                onChange={event => {
                  setIncludeCompletedAppointments(event.target.checked)
                  setConsultationPage(1)
                  setLoading(true)
                }}
              />
              Include completed
            </label>
          </div>}
          {page === 'Consultation' && <input
            className="careOperationsAppointmentSearch"
            type="search"
            aria-label="Search by appointment ID"
            placeholder="Search appointment ID"
            value={appointmentSearch}
            onChange={event => {
              setAppointmentSearch(event.target.value)
              setConsultationPage(1)
              setLoading(true)
            }}
          />}
          <button type="button" className="careOperationsRefresh" aria-label="Refresh appointments" title="Refresh appointments" onClick={() => void load()}>
            <RefreshCw size={17} aria-hidden="true"/>
          </button>
        </div>
        {loading && <p role="status">Loading assigned appointments…</p>}
        {!loading && !appointments.length && <p>{page === 'Consultation'
          ? 'No upcoming appointments are assigned to this doctor.'
          : 'No appointments are assigned to this doctor.'}</p>}
        {appointments.map(appointment => {
          const expanded = expandedAppointmentId === appointment.appointment_id
          return <div className={`careOperationsCardShell ${selectedId === appointment.appointment_id ? 'selected' : ''}`} key={appointment.appointment_id}
            style={{ cursor: 'pointer' }}
            onClick={event => {
              // a click anywhere on the card, outside its buttons and opened details, acts like the card button
              const target = event.target as HTMLElement
              if (target.closest('button, a, input, select, textarea, .careOperationsExpandedDetails')) return
              event.currentTarget.querySelector<HTMLButtonElement>('.careOperationsCardMain')?.click()
            }}>
            <button
              type="button"
              className="careOperationsCardMain"
              style={{ width: '100%', alignSelf: 'stretch', border: 0, background: 'transparent', boxShadow: 'none' }}
              aria-expanded={expanded}
              aria-controls={`appointment-details-${appointment.appointment_id}`}
              onClick={() => {
                // one click opens the details here and the consultation form below
                setSelectedId(appointment.appointment_id)
                setExpandedAppointmentId(expanded ? null : appointment.appointment_id)
                setSymptoms(appointment.symptoms || appointment.request_symptoms || '')
                setEvidenceFiles([])
                setRecordingConsentConfirmed(false)
                setDocumentsVerified(false)
              }}>
              <span className="careOperationsCardTop">
                <span className="careOperationsCardId">#{appointment.appointment_id} · {appointment.patient_name}</span>
                <span className={`careOperationsStatus status-${appointment.status}`}>{appointment.status}</span>
              </span>
              <span className="careOperationsCardSlot"><CalendarDays size={16} aria-hidden="true"/>{formattedSlot(slotStart(appointment), slotEnd(appointment))}</span>
              <span className="careOperationsCardSummary">{appointment.clinic_address || 'Clinic not set'}</span>
            </button>
            <button
              type="button"
              className="careOperationsExpand"
              aria-label={expanded ? 'Show less appointment information' : 'Show more appointment information'}
              aria-expanded={expanded}
              aria-controls={`appointment-details-${appointment.appointment_id}`}
              title={expanded ? 'Show less' : 'Show more'}
              onClick={() => {
                if (selectedId !== appointment.appointment_id) {
                  setSelectedId(appointment.appointment_id)
                  setEvidenceFiles([])
                  setRecordingConsentConfirmed(false)
                  setDocumentsVerified(false)
                }
                setExpandedAppointmentId(expanded ? null : appointment.appointment_id)
              }}
            >
              <ChevronDown size={19} aria-hidden="true"/>
            </button>
            {expanded && <div className="careOperationsExpandedDetails" id={`appointment-details-${appointment.appointment_id}`}>
              <AppointmentExpandedDetails appointment={appointment}/>
            </div>}
          </div>
        })}
        {page === 'Consultation' && <div className="appointmentPagination" aria-label="Assigned appointment pagination">
          <span>{consultationTotal} appointments · 20 per page</span>
          <button
            type="button"
            disabled={consultationPage <= 1 || loading}
            onClick={() => setConsultationPage(current => current - 1)}
          >Previous</button>
          {consultationPageNumbers.map((pageNumber, index) => {
            const previousPage = consultationPageNumbers[index - 1]
            return <span className="pageNumberGroup" key={pageNumber}>
              {previousPage && pageNumber - previousPage > 1 && <span aria-hidden="true">…</span>}
              <button
                type="button"
                aria-label={`Go to appointment page ${pageNumber}`}
                aria-current={pageNumber === consultationPage ? 'page' : undefined}
                className={pageNumber === consultationPage ? 'currentPage' : ''}
                disabled={loading}
                onClick={() => setConsultationPage(pageNumber)}
              >{pageNumber}</button>
            </span>
          })}
          <button
            type="button"
            disabled={consultationPage >= consultationTotalPages || loading}
            onClick={() => setConsultationPage(current => current + 1)}
          >Next</button>
        </div>}
      </section>
      {page === 'Consultation' && selected && selected.status === 'scheduled' && <form className="panel form careOperationsForm" onSubmit={async event => {
        event.preventDefault()
        if (evidenceFiles.length && !recordingConsentConfirmed) {
          setError('Confirm that the patient or guardian consented before recording and uploading evidence.')
          return
        }
        if (selected.identity_document_type && !documentsVerified) {
          setError('Confirm that the identity documents are valid before saving the consultation.')
          return
        }
        const saved = await request('consultation', {
          appointmentId: selected.appointment_id,
          diagnosis,
          symptoms,
          treatment,
          isSecret,
          secretReason,
          documentsVerified,
        }, evidenceFiles, recordingConsentConfirmed)
        if (saved) {
          setDiagnosis('')
          setTreatment('')
          setIsSecret(false)
          setSecretReason('')
          setEvidenceFiles([])
          setRecordingConsentConfirmed(false)
          setDocumentsVerified(false)
        }
      }}>
        <h2>Consultation · Appointment #{selected.appointment_id} · {selected.patient_name}</h2>
        <p>{formattedSlot(slotStart(selected), slotEnd(selected))} · {selected.clinic_address || 'Clinic not set'}</p>
        <p><b>Reported symptoms:</b> {selected.symptoms || 'No symptoms provided'}</p>
        {!!selected.request_files?.length && <PatientUploads appointmentId={selected.appointment_id}
          doctorId={Number(actor)} files={selected.request_files} documentType={selected.identity_document_type}/>}
        <div className="doctorForm">
            <label>Diagnosis<textarea required maxLength={4000} value={diagnosis} onChange={event => setDiagnosis(event.target.value)}/></label>
            <label>Treatment provided<textarea maxLength={4000} value={treatment} onChange={event => setTreatment(event.target.value)}/></label>
        </div>
        <label>Images or videos
          <input
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/quicktime,video/webm"
            multiple
            onChange={event => {
              // add the new files to the ones already chosen, so files can be picked one at a time
              const picked = Array.from(event.target.files || [])
              event.target.value = ''
              const known = new Set(evidenceFiles.map(file => `${file.name}:${file.size}:${file.lastModified}`))
              const files = [...evidenceFiles, ...picked.filter(file => !known.has(`${file.name}:${file.size}:${file.lastModified}`))]
              const totalSize = files.reduce((total, file) => total + file.size, 0)
              if (files.length > MAX_EVIDENCE_FILES) {
                setError(`You can upload at most ${MAX_EVIDENCE_FILES} evidence files.`)
                return
              }
              if (picked.some(file => file.size > MAX_EVIDENCE_FILE_SIZE_BYTES)) {
                setError(`Each evidence file must be ${MAX_EVIDENCE_FILE_SIZE_MB} MB or less.`)
                return
              }
              if (totalSize > MAX_EVIDENCE_TOTAL_SIZE_BYTES) {
                setError(`Evidence files must total ${MAX_EVIDENCE_TOTAL_SIZE_MB} MB or less.`)
                return
              }
              setEvidenceFiles(files)
              setError('')
              setRecordingConsentConfirmed(false)
            }}
          />
        </label>
        {evidenceFiles.length > 0 && <>
          <p>{evidenceFiles.length} file(s) selected. Maximum {MAX_EVIDENCE_FILES} files, {MAX_EVIDENCE_FILE_SIZE_MB} MB each and {MAX_EVIDENCE_TOTAL_SIZE_MB} MB total. Choose again to add more files.</p>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {evidenceFiles.map(file => <li key={`${file.name}:${file.size}:${file.lastModified}`}>
              {file.name} · {(file.size / 1024).toFixed(0)} KB{' '}
              <button type="button" style={{ color: '#b42318' }} onClick={() => {
                setEvidenceFiles(current => current.filter(item => item !== file))
                setRecordingConsentConfirmed(false)
              }}>Remove</button>
            </li>)}
          </ul>
        </>}
        <label className="secretCheckbox">
          <input
            type="checkbox"
            checked={isSecret}
            onChange={event => {
              setIsSecret(event.target.checked)
              if (!event.target.checked) setSecretReason('')
            }}
          />
          Is secret
        </label>
        {isSecret && <label>Secret reason<textarea required maxLength={4000} value={secretReason} onChange={event => setSecretReason(event.target.value)}/></label>}
        {evidenceFiles.length > 0 && <>
          <label className="recordingConsent">
            <input
              type="checkbox"
              checked={recordingConsentConfirmed}
              onChange={event => setRecordingConsentConfirmed(event.target.checked)}
            />
            I confirm the patient or guardian consented before the evidence was recorded and stored.
          </label>
        </>}
        {selected.identity_document_type && <label className="recordingConsent">
          <input type="checkbox" checked={documentsVerified} onChange={event => setDocumentsVerified(event.target.checked)}/>
          I confirm that the identity documents ({selected.identity_document_type}) are valid and match the patient.
        </label>}
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save record and complete appointment'}</button>
      </form>}
      {page === 'Consultation' && (!selected || selected.status !== 'scheduled') && <section className="panel"><p>Select one of your scheduled appointments to complete its consultation.</p></section>}
      <CareOperationsFeedback error={error} notice={notice}/>
    </div>
  }

  const managerList = appointments.filter(item => item.status !== 'cancelled')
  const routeableManagerList = managerList.filter(item =>
    item.appointment_type === 'Clinic pickup'
    && item.status !== 'completed'
    && item.doctor_id != null
    && item.patrol_car_id != null
    && item.clinic_id != null
    && Boolean(item.pickup_location_geojson),
  )
  function selectRouteAppointmentById(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const appointmentId = Number(routeAppointmentIdSearch.trim())
    if (!Number.isSafeInteger(appointmentId) || appointmentId < 1) {
      setRouteAppointmentSearchMessage('Enter a valid appointment ID.')
      return
    }
    const appointment = routeableManagerList.find(item => item.appointment_id === appointmentId)
    if (!appointment) {
      setRouteAppointmentSearchMessage(`Appointment #${appointmentId} is not available for route planning from now onward.`)
      return
    }
    setSelectedId(appointment.appointment_id)
    setRoutePreview(null)
    setRouteChoiceId(null)
    setRouteAppointmentSearchMessage('')
  }
  if (page === 'Overview' || page === 'Appointments') {
    return <div className="careOperationsStack">
      <div className="careOperationsColumns">
        <section className="panel">
          <div className="panelTitle">
            <div>
              <h2>{page === 'Overview' ? 'Requests and appointments' : 'Appointment queue'}</h2>
              <p className="careOperationsPanelSubtitle">Open an appointment to review its details and available actions.</p>
            </div>
            <button type="button" className="careOperationsRefresh" aria-label="Refresh appointments" title="Refresh appointments" onClick={() => void load()}>
              <RefreshCw size={17} aria-hidden="true"/>
            </button>
          </div>
          {loading && <p role="status">Loading appointment queue…</p>}
          {!loading && !managerList.length && <p>No appointments in the queue.</p>}
          {managerList.map(appointment => {
            const expanded = expandedAppointmentId === appointment.appointment_id
            return <div className={`careOperationsCardShell ${selectedId === appointment.appointment_id ? 'selected' : ''}`} key={appointment.appointment_id}>
              <button
                type="button"
                className="careOperationsCardMain"
                onClick={() => setSelectedId(appointment.appointment_id)}>
                <span className="careOperationsCardTop">
                  <span className="careOperationsCardId">#{appointment.appointment_id} · {appointment.patient_name}</span>
                  <span className={`careOperationsStatus status-${appointment.status}`}>{appointment.status}</span>
                </span>
                <span className="careOperationsCardSlot"><CalendarDays size={16} aria-hidden="true"/>{formattedSlot(slotStart(appointment), slotEnd(appointment))}</span>
                <span className="careOperationsCardSummary">{appointment.symptoms || appointment.request_symptoms || 'No symptoms provided'}</span>
              </button>
              <button
                type="button"
                className="careOperationsExpand"
                aria-label={expanded ? 'Show less appointment information' : 'Show more appointment information'}
                aria-expanded={expanded}
                aria-controls={`appointment-details-${appointment.appointment_id}`}
                title={expanded ? 'Show less' : 'Show more'}
                onClick={() => setExpandedAppointmentId(expanded ? null : appointment.appointment_id)}
              >
                <ChevronDown size={19} aria-hidden="true"/>
              </button>
              {expanded && <div className="careOperationsExpandedDetails" id={`appointment-details-${appointment.appointment_id}`}>
                <AppointmentExpandedDetails appointment={appointment}/>
              </div>}
            </div>
          })}
        </section>
        {page === 'Appointments' && <section className="panel form careOperationsForm">
          <h2>Scheduling review</h2>
          {!managerDetail && <p>Select an appointment to review its eligible resources.</p>}
          {managerDetail && <>
            <p><b>{managerDetail.patient_name}</b> · #{managerDetail.appointment_id}</p>
            <p>{formattedSlot(slotStart(managerDetail), slotEnd(managerDetail))}</p>
            <p><b>Symptoms:</b> {managerDetail.symptoms || 'Not provided'}</p>
            <p><b>Pickup:</b> {managerDetail.patient_address || 'Address unavailable'}</p>
            <label>Priority
              <select value={priority} onChange={event => setPriority(Number(event.target.value))}>
                <option value={1}>1 · Normal</option><option value={2}>2 · Elevated</option><option value={3}>3 · High</option><option value={4}>4 · Urgent</option><option value={5}>5 · Critical</option>
              </select>
            </label>
            <button disabled={busy} onClick={() => void request('priority', { appointmentId: managerDetail.appointment_id, priority })}>Save priority</button>
            <label>Doctor · clinic follows this assignment
              <select value={doctorChoice} onChange={event => setDoctorChoice(event.target.value)}>
                {details.doctors.map(doctor => <option key={doctor.doctor_id} value={doctor.doctor_id}>{doctor.doctor_name} · {doctor.clinic_address}</option>)}
              </select>
            </label>
            <label>Eligible patrol car
              <select value={carChoice} onChange={event => setCarChoice(event.target.value)}>
                {details.cars.map(car => <option key={car.patrol_car_id} value={car.patrol_car_id}>Car {car.patrol_car_id} · {car.crew_member_name} · {Math.round(car.distance_to_patient_m)} m</option>)}
              </select>
            </label>
            <button className="primary" disabled={busy || !doctorChoice || !carChoice} onClick={() => void request('assign', {
              appointmentId: managerDetail.appointment_id,
              doctorId: doctorChoice,
              patrolCarId: carChoice,
            })}>Confirm doctor and car</button>
            {managerDetail.clinic_address && <p>Assigned clinic: {managerDetail.clinic_address}</p>}
            {!!details.history.length && <div><h3>Assignment history</h3>{details.history.map(change => <p key={change.assignment_change_id}>{change.previous_doctor_name || 'Unassigned'} → {change.new_doctor_name || 'Unassigned'} · Car {change.previous_patrol_car_id ?? '—'} → {change.new_patrol_car_id ?? '—'}</p>)}</div>}
          </>}
        </section>}
      </div>
      <CareOperationsFeedback error={error} notice={notice}/>
    </div>
  }

  if (page === 'Resource availability') {
    return <div className="careOperationsStack">
      <div className="careOperationsColumns">
        <section className="panel">
          <h2>Resolve an unavailable resource</h2>
          <label className="careOperationsLabel">Appointment<select value={selectedId || ''} onChange={event => setSelectedId(Number(event.target.value))}>
            {managerList.map(appointment => <option key={appointment.appointment_id} value={appointment.appointment_id}>#{appointment.appointment_id} · {appointment.patient_name} · {appointment.status}</option>)}
          </select></label>
          {managerDetail && <>
            <p>{formattedSlot(slotStart(managerDetail), slotEnd(managerDetail))} · {managerDetail.patient_address}</p>
            {managerDetail.doctor_id && <button disabled={busy} onClick={() => void request('doctor-unavailable', {
              appointmentId: managerDetail.appointment_id,
              doctorId: managerDetail.doctor_id,
              day: slotStart(managerDetail).slice(0, 10),
              startTime: slotStart(managerDetail).slice(11, 19) || slotStart(managerDetail).slice(11, 16),
            })}>Mark Dr. {managerDetail.doctor_name} unavailable for this session</button>}
            {managerDetail.patrol_car_id && <button disabled={busy || !assignedCarCandidate} onClick={() => void request('car-unavailable', {
              appointmentId: managerDetail.appointment_id,
              patrolCarId: managerDetail.patrol_car_id,
              areaId: assignedCarCandidate?.area_id,
              day: slotStart(managerDetail).slice(0, 10),
            })}>Mark Car {managerDetail.patrol_car_id} unavailable in this area</button>}
          </>}
        </section>
        <section className="panel form careOperationsForm">
          <h2>Replacement suggestions</h2>
          {!managerDetail && <p>Select an affected appointment.</p>}
          {managerDetail && <>
            <p>Appointment slot remains {formattedSlot(slotStart(managerDetail), slotEnd(managerDetail))}.</p>
            <label>Replacement doctor
              <select value={doctorChoice} onChange={event => setDoctorChoice(event.target.value)}>
                {details.replacementDoctors.map(doctor => <option key={doctor.doctor_id} value={doctor.doctor_id}>{doctor.doctor_name} · {doctor.clinic_address}</option>)}
              </select>
            </label>
            <button disabled={busy || !doctorChoice || !managerDetail.patrol_car_id} onClick={() => void request('assign', {
              appointmentId: managerDetail.appointment_id,
              doctorId: doctorChoice,
              patrolCarId: managerDetail.patrol_car_id,
            })}>Approve replacement doctor</button>
            <label>Replacement patrol car
              <select value={carChoice} onChange={event => setCarChoice(event.target.value)}>
                {details.replacementCars.map(car => <option key={car.patrol_car_id} value={car.patrol_car_id}>Car {car.patrol_car_id} · {car.crew_member_name} · {Math.round(car.distance_to_patient_m)} m</option>)}
              </select>
            </label>
            <button disabled={busy || !carChoice || !managerDetail.doctor_id} onClick={() => void request('assign', {
              appointmentId: managerDetail.appointment_id,
              doctorId: managerDetail.doctor_id,
              patrolCarId: carChoice,
            })}>Approve replacement car</button>
            <h3>Previous and current assignments</h3>
            <p>Doctor: {managerDetail.doctor_name || 'Unassigned'} · Car {managerDetail.patrol_car_id || 'unassigned'}</p>
            {!!details.history.length && details.history.map(change => <p key={change.assignment_change_id}>{change.previous_doctor_name} → {change.new_doctor_name}; Car {change.previous_patrol_car_id} → {change.new_patrol_car_id}</p>)}
          </>}
        </section>
      </div>
      <CareOperationsFeedback error={error} notice={notice}/>
    </div>
  }

  if (page === 'Pickup dispatch') {
    return <PatrolCarAppointments revision={revision}/>
  }

  if (page === 'Traffic and route disruption') {
    return <div className="careOperationsStack">
      <div className="careOperationsColumns careOperationsRoutePlanner">
        <section className="panel">
          <h2>Traffic and route disruption</h2>
          <form className="routeAppointmentSearch" onSubmit={selectRouteAppointmentById}>
            <label htmlFor="routeAppointmentId">Select quickly by appointment ID</label>
            <div>
              <input
                id="routeAppointmentId"
                type="number"
                min="1"
                step="1"
                value={routeAppointmentIdSearch}
                onChange={event => {
                  setRouteAppointmentIdSearch(event.target.value)
                  setRouteAppointmentSearchMessage('')
                }}
                placeholder="Enter appointment ID"
              />
              <button type="submit" disabled={!routeableManagerList.length}>Find</button>
            </div>
            {routeAppointmentSearchMessage && <p role="alert">{routeAppointmentSearchMessage}</p>}
          </form>
          <label className="careOperationsLabel">Appointment<select value={selectedId || ''} onChange={event => {
            const appointmentId = Number(event.target.value)
            setSelectedId(Number.isSafeInteger(appointmentId) && appointmentId > 0 ? appointmentId : null)
            setRoutePreview(null)
            setRouteChoiceId(null)
            setRouteAppointmentSearchMessage('')
          }} disabled={!routeableManagerList.length}>
            {routeableManagerList.length
              ? routeableManagerList.map(appointment => <option key={appointment.appointment_id} value={appointment.appointment_id}>#{appointment.appointment_id} · {appointment.patient_name} · {appointment.status}</option>)
              : <option value="">No appointments available for route planning</option>}
          </select></label>
          {!routeableManagerList.length && <p>No active clinic pickups currently have all locations and assignments needed for route planning.</p>}
          {managerDetail && <>
            <p>Car {managerDetail.patrol_car_id || 'unassigned'} → {managerDetail.patient_address || 'pickup point unavailable'} → {managerDetail.clinic_address || 'clinic not assigned'}</p>
            <p>Appointment time: {formattedSlot(slotStart(managerDetail), slotEnd(managerDetail))}</p>
            <button disabled={routing || busy || !managerDetail.patrol_car_id || !managerDetail.doctor_id} onClick={() => void findOptimalRoutes()}>
              {routing ? 'Calculating optimal routes…' : 'Find optimal routes'}
            </button>
            {!managerDetail.patrol_car_id || !managerDetail.doctor_id ? <p>Confirm a doctor and patrol car before planning a route.</p> : null}
            {routePreview?.appointmentId === managerDetail.appointment_id && <>
              <h3>Optimized route preview</h3>
              <p>Compare the route options below on the map, then save your selected option as a proposal.</p>
              <RouteProposalMap
                points={routePreview.data.points}
                legs={routePreview.data.route_options.find(option => option.id === routeChoiceId)?.legs
                  || routePreview.data.route_options[0].legs}
              />
              <div className="careOperationsLegend">
                <span><i className="routeBlue"/>Patrol car to pickup</span>
                <span><i className="routeGreen"/>Pickup to clinic</span>
              </div>
              <div className="routeOptionList">
                {routePreview.data.route_options.map(option => {
                  const totalMeters = option.legs.reduce((total, leg) => total + leg.meters, 0)
                  const totalMinutes = option.legs.reduce((total, leg) => total + leg.minutes, 0)
                  return <label className="routeChoiceCard" key={option.id}>
                    <input
                      type="radio"
                      name="routeChoice"
                      checked={routeChoiceId === option.id}
                      onChange={() => setRouteChoiceId(option.id)}
                    />
                    <span>
                      <b>{option.label}</b>
                      <small>{(totalMeters / 1000).toFixed(1)} km · about {totalMinutes} min</small>
                      {!option.legs.every(leg => leg.road) && <small>Includes a straight-line estimate where no road route was available.</small>}
                      {option.legs.map((leg, index) => <small key={`${option.id}-${leg.from}`}>
                        {index + 1}. {leg.from === 'car' ? 'Patrol car to pickup' : 'Pickup to clinic'}: {(leg.meters / 1000).toFixed(1)} km · {leg.minutes} min
                      </small>)}
                    </span>
                  </label>
                })}
              </div>
              <button className="primary" disabled={busy || !routeChoiceId} onClick={() => void saveSelectedRoute()}>Create proposal from selected route</button>
            </>}
            {routePlanId && details.routes.some(route => route.route_plan_id === routePlanId && route.plan_status === 'proposed')
              && <button className="primary" disabled={busy} onClick={() => void request('route-approve', {
              appointmentId: managerDetail.appointment_id,
              routePlanId,
            })}>Approve this route plan</button>}
            <div className="careOperationsLegend"><span><i className="routeRed"/>Original route</span><span><i className="routeBlue"/>Suggested/replacement route</span></div>
            {!!details.routes.length && !routePreview && <CareRouteMap legs={details.routes}/>}
            {!!details.routes.length && <div className="careOperationsRouteRows">{details.routes.map(route => <div key={`${route.route_plan_id}-${route.leg_order}`}><b>{route.route_color === 'red' ? 'Original' : 'Suggested'} · {route.leg_type.replaceAll('_', ' ')}</b><span>{route.plan_status} · {route.distance_m == null ? 'Distance unavailable' : `${Math.round(Number(route.distance_m))} m`} · {route.travel_time || 'Travel time unavailable'}</span></div>)}</div>}
          </>}
        </section>
      </div>
      <CareOperationsFeedback error={error} notice={notice}/>
    </div>
  }

  return <section className="panel"><p>Choose a careOperations tab to continue.</p><CareOperationsFeedback error={error} notice={notice}/></section>
}

type PatrolCarAppointment = {
  appointment_id: number
  scheduled_start: string
  scheduled_end: string
  status: string
  patient_name: string
  doctor_name: string | null
  patrol_car_id: number
}

function PatrolCarAppointments({ revision }: { revision: number }) {
  const [appointments, setAppointments] = useState<PatrolCarAppointment[]>([])
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [datesInitialized, setDatesInitialized] = useState(false)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const pageNumbers = Array.from(new Set([
    1, 2, 3,
    page - 1,
    page,
    page + 1,
    totalPages,
  ])).filter(pageNumber => pageNumber >= 1 && pageNumber <= totalPages).sort((a, b) => a - b)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFromDate(dayKey(new Date()))
      setDatesInitialized(true)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!datesInitialized) return
    const controller = new AbortController()
    const params = new URLSearchParams({
      role: 'Manager',
      action: 'patrol-car-appointments',
      page: String(page),
      patrolCarId: search.trim(),
      fromDate,
      toDate,
    })
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      requestJson(`/api/care-operations?${params}`, { signal: controller.signal })
        .then(data => {
          if (controller.signal.aborted) return
          const responsePage = Number(data.page) || 1
          if (responsePage !== page) {
            setTotal(Number(data.total) || 0)
            setTotalPages(Number(data.totalPages) || 1)
            setPage(responsePage)
            return
          }
          setAppointments(data.appointments || [])
          setTotal(Number(data.total) || 0)
          setTotalPages(Number(data.totalPages) || 1)
        })
        .catch(reason => {
          if (controller.signal.aborted) return
          setAppointments([])
          setTotal(0)
          setTotalPages(1)
          setError(reason instanceof Error ? reason.message : 'Unable to load patrol car appointments.')
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [datesInitialized, page, search, fromDate, toDate, revision, refreshKey])

  return <section className="careOperationsStack">
    <div className="panel">
      <div className="panelTitle">
        <div>
          <h2>Patrol car appointments</h2>
          <p className="careOperationsPanelSubtitle">Appointments matching the selected scheduled date range, ordered by scheduled time.</p>
        </div>
        <button type="button" className="careOperationsRefresh" aria-label="Refresh patrol car appointments"
          title="Refresh patrol car appointments" onClick={() => setRefreshKey(value => value + 1)}>
          <RefreshCw size={17} aria-hidden="true"/>
        </button>
      </div>
      <div className="patrolCarAppointmentFilters">
        <label className="careOperationsAppointmentSearchLabel">Search by patrol car ID
          <input
            className="careOperationsAppointmentSearch"
            type="search"
            inputMode="numeric"
            maxLength={10}
            value={search}
            onChange={event => {
              setSearch(event.target.value)
              setPage(1)
            }}
            placeholder="Enter patrol car ID"
          />
        </label>
        <label className="careOperationsAppointmentSearchLabel">From date
          <input
            className="careOperationsAppointmentSearch"
            type="date"
            max={toDate || undefined}
            value={fromDate}
            onChange={event => {
              setFromDate(event.target.value)
              setPage(1)
            }}
          />
        </label>
        <label className="careOperationsAppointmentSearchLabel">To date
          <input
            className="careOperationsAppointmentSearch"
            type="date"
            min={fromDate || undefined}
            value={toDate}
            onChange={event => {
              setToDate(event.target.value)
              setPage(1)
            }}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {loading && !appointments.length && <p role="status">Loading patrol car appointments…</p>}
      {!loading && !error && !appointments.length && <p>No upcoming appointments found.</p>}
      <div aria-busy={loading}>
      {appointments.map(appointment => <article className="careOperationsAppointment" key={appointment.appointment_id}>
        <div className="careOperationsAppointmentHeading">
          <div>
            <strong>Appointment #{appointment.appointment_id}</strong>
            <span className={`careOperationsStatus status-${appointment.status}`}>{appointment.status}</span>
          </div>
          <strong>Car {appointment.patrol_car_id}</strong>
        </div>
        <p><b>Scheduled:</b> {formattedSlot(appointment.scheduled_start, appointment.scheduled_end)}</p>
        <p><b>Patient:</b> {appointment.patient_name}</p>
        <p><b>Doctor:</b> {appointment.doctor_name || 'Not assigned'}</p>
      </article>)}
      {total > 0 && <div className="appointmentPagination" aria-label="Patrol car appointment pagination">
        <span>{total} appointments · 5 per page</span>
        <button type="button" disabled={loading || page <= 1} onClick={() => setPage(current => current - 1)}>Previous</button>
        {pageNumbers.map((pageNumber, index) => {
          const previousPage = pageNumbers[index - 1]
          return <span className="pageNumberGroup" key={pageNumber}>
            {previousPage && pageNumber - previousPage > 1 && <span aria-hidden="true">…</span>}
            <button
              type="button"
              aria-label={`Go to appointment page ${pageNumber}`}
              aria-current={pageNumber === page ? 'page' : undefined}
              className={pageNumber === page ? 'currentPage' : ''}
              disabled={loading}
              onClick={() => setPage(pageNumber)}
            >{pageNumber}</button>
          </span>
        })}
        <button type="button" disabled={loading || page >= totalPages} onClick={() => setPage(current => current + 1)}>Next</button>
      </div>}
      </div>
    </div>
  </section>
}

function AppointmentExpandedDetails({ appointment }: { appointment: Appointment }) {
  return <>
    <section className="careOperationsDetailGroup">
      <h3><CalendarDays size={16} aria-hidden="true"/> Visit</h3>
      <dl className="careOperationsDetailGrid">
        <div><dt>Appointment time</dt><dd>{formattedSlot(slotStart(appointment), slotEnd(appointment))}</dd></div>
        <div><dt>Priority</dt><dd>{appointment.priority ?? 'Not set'}</dd></div>
      </dl>
    </section>
    <section className="careOperationsDetailGroup">
      <h3><Stethoscope size={16} aria-hidden="true"/> Care needs</h3>
      <dl className="careOperationsDetailGrid">
        <div className="careOperationsDetailWide"><dt>Symptoms</dt><dd>{appointment.symptoms || appointment.request_symptoms || 'Not provided'}</dd></div>
        {appointment.appointment_type !== 'Online consultation' &&
          <div className="careOperationsDetailWide"><dt>Pickup location</dt><dd>{appointment.pickup_address || appointment.patient_address || 'Address not available'}</dd></div>}
      </dl>
    </section>
    <section className="careOperationsDetailGroup">
      {appointment.appointment_type === 'Online consultation'
        ? <>
            <h3><Stethoscope size={16} aria-hidden="true"/> Care team</h3>
            <dl className="careOperationsDetailGrid">
              <div><dt>Doctor</dt><dd>{appointment.doctor_name || 'Awaiting assignment'}</dd></div>
              <div><dt>Clinic</dt><dd>{appointment.clinic_address || 'Clinic not assigned'}</dd></div>
            </dl>
          </>
        : <>
            <h3><CarFront size={16} aria-hidden="true"/> Care team &amp; transport</h3>
            <dl className="careOperationsDetailGrid">
              <div><dt>Doctor</dt><dd>{appointment.doctor_name || 'Awaiting assignment'}</dd></div>
              <div><dt>Patrol car</dt><dd>{appointment.patrol_car_id ? `Car ${appointment.patrol_car_id}` : 'Awaiting assignment'}</dd></div>
              <div className="careOperationsDetailWide"><dt>Clinic</dt><dd>{appointment.clinic_address || 'Clinic not assigned'}</dd></div>
            </dl>
          </>}
    </section>
    {!!appointment.route_legs?.length && <section className="careOperationsDetailGroup careOperationsExpandedRoute">
      <h3><MapPin size={16} aria-hidden="true"/> Approved route <span>{appointment.route_legs.length} leg{appointment.route_legs.length === 1 ? '' : 's'}</span></h3>
      <CareRouteMap legs={appointment.route_legs}/>
    </section>}
  </>
}

function CareOperationsFeedback({ error, notice }: { error: string; notice: string }) {
  return <>
    {error && <p className="careOperationsError" role="alert">{error}</p>}
    {notice && <p className="careOperationsNotice" role="status">{notice}</p>}
  </>
}

const UPLOAD_LABEL: Record<string, string> = {
  symptom_picture: 'Symptom picture',
  symptom_video: 'Symptom video',
  identity_document: 'Identity document',
  face_image: 'Face image',
}

// Files the patient sent with the request, opened through the doctor only route
function PatientUploads({ appointmentId, doctorId, files, documentType }: {
  appointmentId: number
  doctorId: number
  files: Array<{ file_no: number; file_kind: string; content_type: string }>
  documentType?: string | null
}) {
  return <div style={{ display: 'grid', gap: 8 }}>
    <h3 style={{ margin: '8px 0 0' }}>Patient uploads</h3>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
      {files.map(file => {
        const url = `/api/appointments/${appointmentId}/request-files/${file.file_no}?role=Doctor&actor=${doctorId}`
        const label = UPLOAD_LABEL[file.file_kind] ?? file.file_kind
        return <figure key={file.file_no} style={{ margin: 0, border: '1px solid #e2e8f0', borderRadius: 10, padding: 8, background: '#fff' }}>
          {file.content_type.startsWith('video/')
            ? <video src={url} controls preload="metadata" style={{ width: '100%', maxHeight: 200, borderRadius: 6 }}/>
            : <a href={url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={label} style={{ width: '100%', maxHeight: 200, objectFit: 'contain', borderRadius: 6 }}/>
              </a>}
          <figcaption style={{ fontSize: 13, marginTop: 6 }}>
            {label}{file.file_kind === 'identity_document' && documentType ? ` · ${documentType}` : ''}
          </figcaption>
        </figure>
      })}
    </div>
  </div>
}
