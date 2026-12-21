'use client'
import EvidenceRetention from './EvidenceRetention'
import {
  AuditTrail,
  ConsentButtons,
  Fleet,
  History,
  useFleet,
  useVisits,
  type Visit as BoardVisit,
  VisitBoard
} from './VisitBoard'
import { Profile } from './Profile'
import { PatientMap } from './PatientMap'
import { CareOperationsWorkspace } from './CareOperationsWorkspace'
import { DoctorVisitHistory } from './DoctorVisitHistory'
import { AppointmentRouteMap } from './AppointmentRouteMap'
import { ManagerCancelButton } from './ManagerCancel'
import { DatabaseConsole } from './DatabaseConsole'
import { ManagerResourceAvailability } from './ManagerResourceAvailability'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import type {
  Visit,
  PatientOption,
  DoctorOption,
  NearbyDoctorOption,
  PatrolCarOption,
  NearbyPatrolCarOption,
} from './components/dashboard-types'
import {
  Activity,
  CalendarDays,
  Car,
  Check,
  EyeOff,
  ChevronRight,
  ClipboardList,
  FolderOpen,
  LayoutDashboard,
  Map as MapIcon,
  MapPinned,
  Menu,
  Pencil,
  Route,
  ShieldCheck,
  Search,
  LogIn,
  LogOut,
  UserRound,
  X,
} from 'lucide-react'

const localDay = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
const fmt = (s: string, opt: Intl.DateTimeFormatOptions) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', opt)

type SessionAccount = {
  user_id: number
  username: string
  role: 'patient' | 'doctor' | 'manager' | 'admin'
  patient_id: number | null
  doctor_id: number | null
  name: string
}

const roleLabel = {patient: 'Patient', doctor: 'Doctor', manager: 'Manager', admin: 'Admin'} as const
const homePage = (role: string) =>
  role === 'Patient' ? 'Request appointment' : role === 'Doctor' ? 'Consultation' : role === 'Admin' ? 'Access log' : 'Appointments'

export default function App() {
  const [role, R] = useState('Patient');
  const [account, setAccount] = useState<SessionAccount | null>(null)
  const [page, P] = useState('Request appointment');
  const [mobile, S] = useState(false);
  const [ready, Q] = useState(false);
  const [name] = useState('');
  const [filter, U] = useState('All');
  const [toast, Z] = useState('');
  const [today, setToday] = useState('')
  const [revision, reloadCalendar] = useState(0)
  const [patientRecords, setPatientRecords] = useState<PatientOption[]>([]), [patientLoadError, setPatientLoadError] = useState(false)
  const [databasePatientVisits, setDatabasePatientVisits] = useState<{
    patientId: number
    visits: Visit[]
  } | null>(null)
  const [appointmentLoadError, setAppointmentLoadError] = useState<{
    patientId: number
    message: string
  } | null>(null)
  const [databaseRoleVisits, setDatabaseRoleVisits] = useState<Visit[]>([])
  const [appointmentApiLoading, setAppointmentApiLoading] = useState(false)
  const [appointmentPage, setAppointmentPage] = useState(1)
  const [appointmentTotalPages, setAppointmentTotalPages] = useState(1)
  const appointmentPageSize = 10
  const [managerPage, setManagerPage] = useState(1)
  const [managerAppointments, setManagerAppointments] = useState<Visit[]>([])
  const [managerTotal, setManagerTotal] = useState(0)
  const [managerTotalPages, setManagerTotalPages] = useState(1)
  const [managerAppointmentsLoading, setManagerAppointmentsLoading] = useState(false)
  const [managerAppointmentsError, setManagerAppointmentsError] = useState('')
  const [managerBookingSearch, setManagerBookingSearch] = useState('')
  const managerPageSize = 10
  const [unassignedAppointments, setUnassignedAppointments] = useState<Visit[]>([])
  const [unassignedTotal, setUnassignedTotal] = useState(0)
  const [unassignedTotalPages, setUnassignedTotalPages] = useState(1)
  const [unassignedPage, setUnassignedPage] = useState(1)
  const [unassignedBookingSearch, setUnassignedBookingSearch] = useState('')
  const [unassignedLoading, setUnassignedLoading] = useState(false)
  const [unassignedError, setUnassignedError] = useState('')
  const [nearbyDoctorOptions, setNearbyDoctorOptions] = useState<Record<number, NearbyDoctorOption[]>>({})
  const [nearbyPatrolCarOptions, setNearbyPatrolCarOptions] = useState<Record<number, NearbyPatrolCarOption[]>>({})
  const [patrolCars, setPatrolCars] = useState<PatrolCarOption[]>([])
  const [assignmentChoices, setAssignmentChoices] = useState<Record<number, {doctorId: string; patrolCarId: string}>>({})
  const [assignmentSavingId, setAssignmentSavingId] = useState<number | null>(null)
  const [assignmentError, setAssignmentError] = useState('')
  const [priorityUpdateId, setPriorityUpdateId] = useState<number | null>(null)
  const [priorityUpdateError, setPriorityUpdateError] = useState('')
  const [editingManagerAppointmentId, setEditingManagerAppointmentId] = useState<number | null>(null)
  const [routeMapAppointmentId, setRouteMapAppointmentId] = useState<number | null>(null)
  const [managerEditDate, setManagerEditDate] = useState('')
  const [managerEditTime, setManagerEditTime] = useState('')
  const [managerEditDoctorId, setManagerEditDoctorId] = useState<number | null>(null)
  const [managerEditSaving, setManagerEditSaving] = useState(false)
  const [managerEditError, setManagerEditError] = useState('')
  const [pi, PI] = useState(1);
  const [recordSearch, setRecordSearch] = useState('');
  const [doctorRecords, setDoctorRecords] = useState<DoctorOption[]>([])
  const [doctorId, setDoctorId] = useState<number | null>(null)
  const [doctor, chooseDoctor] = useState('')
  const patients = patientRecords.map(patient => patient.full_name)
  const activePatient = patientRecords.find(patient => patient.patient_id === pi)?.full_name || patients[0] || name
  // A signed in account opens the workspace of its own role, patient or doctor.
  useEffect(() => {
    let alive = true
    fetch('/api/auth/me', {cache: 'no-store'})
      .then(response => response.ok ? response.json() : {user: null})
      .then(({user}: {user: SessionAccount | null}) => {
        if (!alive || !user) return
        const nextRole = roleLabel[user.role]
        setAccount(user)
        R(nextRole)
        P(homePage(nextRole))
        if (nextRole === 'Manager') {
          setManagerAppointmentsLoading(true)
          setUnassignedLoading(true)
        }
        if (user.patient_id) PI(user.patient_id)
        if (user.doctor_id) {
          setDoctorId(user.doctor_id)
          chooseDoctor(user.name)
        }
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  const signOut = async () => {
    await fetch('/api/auth/sign-out', {method: 'POST'}).catch(() => {})
    setAccount(null)
  }
  useEffect(() => {
    const controller = new AbortController()

    fetch('/api/patients', {signal: controller.signal})
      .then(response => {
        if (!response.ok) throw new Error('Patient API returned an error')
        return response.json() as Promise<PatientOption[]>
      })
      .then(rows => {
        if (!rows.length) throw new Error('No patients were returned')
        const sortedRows = [...rows].sort((a, b) => a.patient_id - b.patient_id)
        setPatientRecords(sortedRows)
        PI(current => sortedRows.some(patient => patient.patient_id === current) ? current : sortedRows[0].patient_id)
        setPatientLoadError(false)
      })
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.warn('Could not load database patients; using demo patients', error)
          setPatientLoadError(true)
        }
      })

    return () => controller.abort()
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/doctors', {signal: controller.signal})
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Unable to load doctors')))
      .then((rows: DoctorOption[]) => {
        setDoctorRecords(rows)
        if (rows.length) {
          setDoctorId(current => rows.some(row => row.doctor_id === current) ? current : rows[0].doctor_id)
          chooseDoctor(current => rows.some(row => row.full_name === current) ? current : rows[0].full_name)
        }
      })
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.warn('Could not load database doctors', error)
        }
      })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (role !== 'Manager') return
    const controller = new AbortController()
    fetch('/api/patrol-cars', {signal: controller.signal})
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Unable to load patrol cars')))
      .then((rows: PatrolCarOption[]) => setPatrolCars(rows))
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.warn('Could not load patrol cars for appointment assignment', error)
        }
      })
    return () => controller.abort()
  }, [role])
  const fleet=useFleet(role,revision)
  useEffect(() => {
    if (today && !ready) Q(true)
  }, [today, ready])
  useEffect(() => {
    // Only the "Appointments" view reads these rows
    if (role !== 'Patient' || page !== 'Appointments') return

    const controller = new AbortController()
    const patientId = pi

    fetch(`/api/calendar?visits=1&patient=${patientId}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Appointment API returned an error')
        return response.json()
      })
      .then((rows: {
        appointment_id: number
        scheduled_start: string
        scheduled_end: string
        priority: number
        doctor_id: number
        doctor_name: string
        appointment_type: string
        patrol_car_id: number | null
      }[]) => {
        const databaseVisits: Visit[] = rows.map(row => {
          const [day, scheduledTime] = row.scheduled_start.split(' ')
          return {
            id: row.appointment_id, patientId, doctorId:row.doctor_id,
            day,
            time: scheduledTime.slice(0, 5),
            priority: row.priority,
            doctor: row.doctor_name,
            mode: row.appointment_type || (row.patrol_car_id ? 'Clinic pickup' : 'Online consultation'),
            car: row.patrol_car_id,
            patient: activePatient,
          }
        })
        setDatabasePatientVisits({patientId, visits: databaseVisits})
        setAppointmentLoadError(null)
      })
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.warn('Could not load database appointments', error)
          setAppointmentLoadError({
            patientId,
            message: 'Could not load appointments from the database.',
          })
        }
      })

    return () => controller.abort()
  }, [revision, role, page, pi, activePatient])
  useEffect(() => {
    setDatabaseRoleVisits([])
    if(page!=='Appointments'||role==='Patient'||(role==='Doctor'&&!doctorId)||role==='Manager')return
    const controller = new AbortController()
    setAppointmentApiLoading(true)
    const url = '/api/calendar?visits=1' + (role==='Doctor'
      ? `&doctor=${doctorId}&page=${appointmentPage}&pageSize=${appointmentPageSize}&mode=${encodeURIComponent(filter)}`
      : '')

    fetch(url, {signal: controller.signal})
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Appointment API returned an error')))
      .then((payload: {
        rows?: {
          appointment_id: number
          scheduled_start: string
          scheduled_end: string
          priority?: number
          status?: string | null
          patient_id: number
          patient_name?: string
          doctor_id: number
          doctor_name?: string
          appointment_type?: string
          patrol_car_id: number | null
        }[]
        totalPages?: number
      } | {
        appointment_id: number
        scheduled_start: string
        scheduled_end: string
        priority: number
        status?: string | null
        patient_id: number
        patient_name?: string
        doctor_id: number
        doctor_name?: string
        appointment_type?: string
        patrol_car_id: number | null
      }[]) => {
        const rows = role==='Doctor' && !Array.isArray(payload) ? payload.rows || [] : payload as {
          appointment_id: number
          scheduled_start: string
          scheduled_end: string
          priority: number
          status?: string | null
          patient_id: number
          patient_name?: string
          doctor_id: number
          doctor_name?: string
          appointment_type?: string
          patrol_car_id: number | null
        }[]
        if (role==='Doctor' && !Array.isArray(payload))
          setAppointmentTotalPages(payload.totalPages || 1)
        setDatabaseRoleVisits(rows.map(row => {
          const [day, scheduledTime] = row.scheduled_start.split(' ')
          return {
            id: row.appointment_id, patientId:row.patient_id, doctorId:row.doctor_id,
            day,
            time: scheduledTime?.slice(0, 5) || '00:00',
            priority: row.priority,
            doctor: row.doctor_name || doctorRecords.find(item => item.doctor_id === row.doctor_id)?.full_name || `Doctor ${row.doctor_id}`,
            mode: row.appointment_type || (row.patrol_car_id ? 'Clinic pickup' : 'Online consultation'),
            car: row.patrol_car_id,
            patient: row.patient_name || patientRecords.find(item => item.patient_id === row.patient_id)?.full_name,
          }
        }))
      })
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.warn('Could not load database appointments', error)
          setDatabaseRoleVisits([])
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setAppointmentApiLoading(false)
      })
    return () => controller.abort()
  }, [revision, role, page, doctorId, doctorRecords, patientRecords, appointmentPage, filter])
  useEffect(() => {
    if (role !== 'Manager' || page !== 'Appointments') return
    const controller = new AbortController()
    const searchParams = new URLSearchParams({
      visits: '1',
      manager: '1',
      page: String(managerPage),
    })
    if (managerBookingSearch.trim()) searchParams.set('bookingId', managerBookingSearch.trim())
    fetch(`/api/calendar?${searchParams}`, {signal: controller.signal})
      .then(response => response.ok
        ? response.json()
        : response.json().then(body => Promise.reject(new Error(body.error || 'Unable to load appointments'))))
      .then((result: {
        rows: {
          appointment_id: number
          patient_id: number
          patient_name: string
          doctor_id: number
          doctor_name: string
          scheduled_start: string
          priority: number
          appointment_type: string
          patrol_car_id: number | null
        }[]
        total: number
        totalPages: number
      }) => {
        setManagerAppointments(result.rows.map(row => {
          const [day, scheduledTime] = row.scheduled_start.split(' ')
          return {
            id: row.appointment_id,
            patientId: row.patient_id,
            doctorId: row.doctor_id,
            day,
            time: scheduledTime,
            priority: row.priority,
            doctor: row.doctor_name,
            mode: row.appointment_type,
            car: row.patrol_car_id,
            patient: row.patient_name,
          }
        }))
        setManagerTotal(result.total)
        setManagerTotalPages(result.totalPages)
        setManagerAppointmentsError('')
      })
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.warn('Could not load manager appointments', error)
          setManagerAppointmentsError('Could not load appointments from the database.')
          setManagerAppointments([])
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setManagerAppointmentsLoading(false)
      })
    return () => controller.abort()
  }, [revision, role, page, managerPage, managerBookingSearch, today])
  useEffect(() => {
    if (role !== 'Manager' || page !== 'Appointments') return
    const controller = new AbortController()
    const searchParams = new URLSearchParams({
      manager: '1',
      unassigned: '1',
      page: String(unassignedPage),
    })
    if (unassignedBookingSearch.trim()) searchParams.set('bookingId', unassignedBookingSearch.trim())
    fetch(`/api/calendar?${searchParams}`, {signal: controller.signal})
      .then(response => response.ok
        ? response.json()
        : response.json().then(body => Promise.reject(new Error(body.error || 'Unable to load unassigned appointments'))))
      .then(async (result: {
        rows: {
          appointment_id: number
          patient_id: number
          patient_name: string
          doctor_id: number | null
          doctor_name: string | null
          scheduled_start: string
          appointment_type: string
          patrol_car_id: number | null
          priority: number
        }[]
        total: number
        totalPages: number
      }) => {
        const patientIds = [...new Set(result.rows.map(row => row.patient_id))]
        const [doctorResponse, patrolCarResponse] = patientIds.length
          ? await Promise.all([
              fetch(`/api/nearby-doctors?patientIds=${patientIds.join(',')}`, {signal: controller.signal}),
              fetch(`/api/nearby-patrol-cars?patientIds=${patientIds.join(',')}`, {signal: controller.signal}),
            ])
          : [null, null]
        for (const response of [doctorResponse, patrolCarResponse]) {
          if (response && !response.ok) {
            const body = await response.json()
            throw new Error(body.error || 'Unable to load nearby assignment options')
          }
        }
        const doctorRows: NearbyDoctorOption[] = doctorResponse ? await doctorResponse.json() : []
        const patrolCarRows: NearbyPatrolCarOption[] = patrolCarResponse ? await patrolCarResponse.json() : []
        const doctorsByPatient = doctorRows.reduce<Record<number, NearbyDoctorOption[]>>((grouped, doctor) => {
          ;(grouped[doctor.patient_id] ||= []).push(doctor)
          return grouped
        }, {})
        const patrolCarsByPatient = patrolCarRows.reduce<Record<number, NearbyPatrolCarOption[]>>((grouped, car) => {
          ;(grouped[car.patient_id] ||= []).push(car)
          return grouped
        }, {})
        const rows = result.rows.map(row => {
          const [day, scheduledTime] = row.scheduled_start.split(' ')
          return {
            id: row.appointment_id,
            patientId: row.patient_id,
            doctorId: row.doctor_id ?? undefined,
            day,
            time: scheduledTime,
            priority: row.priority,
            doctor: row.doctor_name || '',
            mode: row.appointment_type,
            car: row.patrol_car_id,
            patient: row.patient_name,
          }
        })
        setUnassignedAppointments(rows)
        setNearbyDoctorOptions(doctorsByPatient)
        setNearbyPatrolCarOptions(patrolCarsByPatient)
        setAssignmentChoices(Object.fromEntries(rows.map(row => [row.id, {
          doctorId: row.doctorId != null
            ? String(row.doctorId)
            : String(doctorsByPatient[row.patientId ?? -1]?.find(doctor => doctor.distance_km !== null)?.doctor_id ?? ''),
          patrolCarId: row.car != null &&
            patrolCarsByPatient[row.patientId ?? -1]?.some(car => car.patrol_car_id === row.car)
            ? String(row.car)
            : String(patrolCarsByPatient[row.patientId ?? -1]?.find(car => car.distance_km !== null)?.patrol_car_id ?? ''),
        }])))
        setUnassignedTotal(result.total)
        setUnassignedTotalPages(result.totalPages)
        setUnassignedError('')
      })
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.warn('Could not load unassigned appointments', error)
          setUnassignedError('Could not load appointments awaiting assignment.')
          setUnassignedAppointments([])
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setUnassignedLoading(false)
      })
    return () => controller.abort()
  }, [revision, role, page, unassignedPage, unassignedBookingSearch, today])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => Z(''), 3500);
      return () => clearTimeout(t)
    }
  }, [toast])
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        S(false)
      }
    }

    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const patientName = (v: { patient?: string }) => v.patient || name

  const ownVisits = role === 'Patient'
    ? databasePatientVisits?.patientId === pi ? databasePatientVisits.visits : []
    : databaseRoleVisits
  const actor = role === 'Patient' ? activePatient : role === 'Doctor' ? doctor : role === 'Manager' ? 'Jing-Li Chen' : role
  const liveActor = role === 'Patient' ? pi : role === 'Doctor' ? (doctorId || 0) : role === 'Manager' ? 389 : 1
  const live = {
    ...useVisits(role, pi, doctorId, revision),
    role,
    actor: liveActor,
    revision,
    refresh: () => reloadCalendar(value => value + 1),
  }
  const loadError = live.error
  const clinic = 'Central clinic'
  const sortedManagerAppointments = [...managerAppointments].sort((a, b) =>
    (a.day + a.time).localeCompare(b.day + b.time) ||
    (b.priority ?? 1) - (a.priority ?? 1) ||
    a.id - b.id
  )
  const managerPageNumbers = Array.from(new Set([
    1, 2, 3, 4, 5,
    managerPage - 1, managerPage, managerPage + 1,
    managerTotalPages,
  ])).filter(pageNumber => pageNumber >= 1 && pageNumber <= managerTotalPages).sort((a, b) => a - b)
  const unassignedPageNumbers = Array.from(new Set([
    1, 2, 3, 4,
    unassignedPage - 1, unassignedPage, unassignedPage + 1,
    unassignedTotalPages,
  ])).filter(pageNumber => pageNumber >= 1 && pageNumber <= unassignedTotalPages).sort((a, b) => a - b)
  const goToUnassignedPage = (pageNumber: number) => {
    if (pageNumber === unassignedPage || unassignedLoading) return
    setUnassignedLoading(true)
    setUnassignedError('')
    setUnassignedPage(pageNumber)
  }
  const appointmentPageNumbers = Array.from(new Set([
    1, 2, 3, 4,
    appointmentPage - 1, appointmentPage, appointmentPage + 1,
    appointmentTotalPages,
  ])).filter(pageNumber => pageNumber >= 1 && pageNumber <= appointmentTotalPages).sort((a, b) => a - b)
  const goToAppointmentPage = (pageNumber: number) => {
    if (pageNumber === appointmentPage || appointmentApiLoading) return
    setAppointmentApiLoading(true)
    setAppointmentPage(pageNumber)
  }
  const goToManagerPage = (pageNumber: number) => {
    if (pageNumber === managerPage || managerAppointmentsLoading) return
    setManagerAppointmentsLoading(true)
    setManagerPage(pageNumber)
  }
  const patientAppointmentsLoading = role === 'Patient' && databasePatientVisits?.patientId !== pi &&
    appointmentLoadError?.patientId !== pi
  const [now, tick] = useState(0)
  useEffect(() => {
    const updateTime = () => {
      const current = new Date();
      tick(current.getTime());
      setToday(localDay(current));
    };
    updateTime();
    const t = setInterval(updateTime, 15000);
    return () => clearInterval(t)
  }, [])
  const phase = (v: Visit) => {
    const start = new Date(v.day + 'T' + v.time).getTime();
    if(v.status==='completed') return 'Past'
    const end=v.ended?new Date(v.ended.replace(' ','T')).getTime():start+30*60000
    return now < start ? 'Planned' : now < end ? 'Current' : 'Past'
  }
  const updateManagerPriority = async (appointmentId: number, priority: number) => {
    setPriorityUpdateId(appointmentId)
    setPriorityUpdateError('')
    try {
      const response = await fetch(`/api/appointments/${appointmentId}`, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({priority}),
      })
      if (!response.ok) {
        const result = await response.json()
        throw new Error(result.error || 'Unable to update priority')
      }
      setManagerAppointments(current => current.map(appointment =>
        appointment.id === appointmentId ? {...appointment, priority} : appointment
      ))
      setUnassignedAppointments(current => current.map(appointment =>
        appointment.id === appointmentId ? {...appointment, priority} : appointment
      ))
      reloadCalendar(current => current + 1)
    } catch (error) {
      console.error('Could not update appointment priority', error)
      setPriorityUpdateError(error instanceof Error ? error.message : 'Unable to update priority')
    } finally {
      setPriorityUpdateId(null)
    }
  }
  const saveManagerAppointment = async (appointmentId: number) => {
    if (!managerEditDate || !managerEditTime || !managerEditDoctorId) {
      setManagerEditError('Choose an appointment date, time and doctor.')
      return
    }
    setManagerEditSaving(true)
    setManagerEditError('')
    try {
      const response = await fetch(`/api/appointments/${appointmentId}`, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({date: managerEditDate, time: managerEditTime, doctorId: managerEditDoctorId}),
      })
      if (!response.ok) {
        const result = await response.json()
        throw new Error(result.error || 'Unable to update appointment')
      }
      setEditingManagerAppointmentId(null)
      setManagerAppointmentsLoading(true)
      reloadCalendar(current => current + 1)
    } catch (error) {
      console.error('Could not update appointment date, time and doctor', error)
      setManagerEditError(error instanceof Error ? error.message : 'Unable to update appointment')
    } finally {
      setManagerEditSaving(false)
    }
  }
  const saveUnassignedAssignment = async (appointment: Visit) => {
    const choice = assignmentChoices[appointment.id]
    const doctorId = Number(choice?.doctorId)
    const patrolCarId = appointment.mode === 'Clinic pickup'
      ? choice?.patrolCarId ? Number(choice.patrolCarId) : null
      : appointment.car
    if (!Number.isSafeInteger(doctorId) || doctorId < 1) {
      setAssignmentError('Select a doctor for the appointment.')
      return
    }
    if (appointment.mode === 'Clinic pickup' && patrolCarId === null) {
      setAssignmentError('Select a patrol car for this clinic pickup.')
      return
    }

    setAssignmentSavingId(appointment.id)
    setAssignmentError('')
    try {
      const response = await fetch(`/api/appointments/${appointment.id}`, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({doctorId, patrolCarId}),
      })
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || 'Unable to assign appointment')
      }
      if (result.status !== 'scheduled') {
        throw new Error(`Assignment did not set the appointment status to scheduled (received: ${result.status ?? 'unknown'}).`)
      }
      setAssignmentError('')
      setUnassignedLoading(true)
      setManagerAppointmentsLoading(true)
      reloadCalendar(current => current + 1)
    } catch (error) {
      console.error('Could not assign appointment doctor or patrol car', error)
      setAssignmentError(error instanceof Error ? error.message : 'Unable to assign appointment')
    } finally {
      setAssignmentSavingId(null)
    }
  }
  const go = (p: string, nextRole = role) => {
      S(false);
      // Clicking the page that is already open changes nothing. Setting the
      // loading flags here would leave "Loading…" on screen for good, because
      // the effects that clear them only run again when their inputs change.
      if (p === page && nextRole === role) return
      P(p);
      U('All');
      setAppointmentPage(1);
      setManagerPage(1);
      setUnassignedPage(1);
      if (nextRole === 'Manager' && p === 'Appointments') {
        setManagerAppointmentsLoading(true);
        setManagerAppointmentsError('');
        setUnassignedLoading(true);
        setUnassignedError('')
      }
  }
  const menus =
    role === 'Manager' ? ['Appointments', 'Pickup dispatch', 'Doctor availability', 'Car availability', 'Traffic and route disruption', 'Evidence retention'] :
    role === 'Patient' ? ['Request appointment', 'My appointments', 'Medical records', 'My profile', 'Patient map'] :
    role === 'Doctor' ? ['Consultation', 'Medical records']
        : ['Access log', 'Database']
  const showCareOperationsWorkspace =
    (role === 'Patient' && ['Request appointment', 'My appointments'].includes(page)) ||
    (role === 'Doctor' && ['Consultation', 'Appointments'].includes(page)) ||
    (role === 'Manager' && ['Pickup dispatch', 'Traffic and route disruption'].includes(page))
  const pageIcons = {
    'Request appointment': CalendarDays,
    'My appointments': CalendarDays,
    'Consultation': ClipboardList,
    'Appointments': CalendarDays,
    'Medical records': FolderOpen,
    'My profile': UserRound,
    'Patient map': MapPinned,
    'Pickup dispatch': Route,
    'Doctor availability': UserRound,
    'Car availability': Car,
    'Traffic and route disruption': Route,
    'Database': LayoutDashboard,
    'Evidence retention': ShieldCheck,
    'Access log': ShieldCheck,
  }
  const recordList = <History key={role+actor} {...live} compact={page!=="Medical records"} search={role === 'Patient' ? recordSearch : ''}/>
  const visitCard = (v: Visit, actions = false) => <div className="visit" key={v.id}>
    <div className="datebox"><small>{fmt(v.day, {month: 'short'})}</small><b>{fmt(v.day, {day: 'numeric'})}</b></div>
    <div className="vinfo">
      <strong>{v.mode}</strong><small>{v.doctor} · {v.time}</small><small>{v.mode === 'Clinic pickup' ? clinic : 'Online appointment'}</small>
      {role === 'Doctor' && <small>Appointment ID: {v.id}</small>}
    </div>
    {actions && role==="Patient" && <ConsentButtons visit={v as unknown as BoardVisit} refresh={live.refresh}/>}
    </div>
  return <div className={`shell role-${role.toLowerCase()}`}>
    <aside className={mobile ? 'open' : ''}>
      <div className="brand"><span className="brandIcon"><Activity size={26}/></span>Careway</div>
      <nav>{menus.map(m => {
        const I = pageIcons[m as keyof typeof pageIcons] || FolderOpen;
        return <button key={m} className={page === m ? 'active' : ''} onClick={() => go(m)}><I size={18}/>{m}</button>
      })}{role === 'Manager' && <Link className="navLink" href="/demo"><MapIcon size={18}/>Live dispatch map</Link>}</nav>
      <div className="sideBottom">
        <div className="account"><span
          className="avatar">{role === 'Patient' ? activePatient.split(' ').map(x => x[0]).join('').slice(0, 2) : role[0]}</span><span><strong>{role === 'Patient' ? activePatient : role === 'Doctor' ? doctor : account && roleLabel[account.role] === role ? account.name : role === 'Admin' ? 'Guan-Li Yuan' : 'Jing-Li Chen'}</strong><small>{role} account</small></span>
        </div>
      </div>
    </aside>
    {mobile && <button aria-label="Close menu" className="scrim" onClick={() => S(false)}/>}
    <main>
      <header>
        <div>
          <button className="mobileBtn" aria-label="Open menu" onClick={() => S(true)}><Menu/></button>
          <span>{role} portal</span><ChevronRight size={14}/><b>{page}</b></div>
        <div className="headerControls">
          <select aria-label="Demo workspace role"
                  value={role}
                  onChange={e => {
                    const selectedRole = e.target.value
                    R(selectedRole);
                    go(homePage(selectedRole), selectedRole)
                  }}>{['Patient', 'Doctor', 'Manager', 'Admin'].map(r =>
            <option key={r}>{r}</option>)}</select>{role === 'Patient' &&
            <select aria-label="Demo patient" value={pi}
                    onChange={e => {
                      PI(Number(e.target.value));
                    }}>
              {patientRecords.map(patient => <option value={patient.patient_id} key={patient.patient_id}>
                {patient.patient_id} - {patient.full_name}
              </option>)}
            </select>}{role === 'Patient' && patientLoadError &&
            <small role="status">Database unavailable; showing demo patients.</small>}{role === 'Doctor' &&
            <select aria-label="Doctor" value={doctorId ?? ''} onChange={e => {
              const id = Number(e.target.value)
              const selected = doctorRecords.find(row => row.doctor_id === id)
              setDoctorId(id)
              chooseDoctor(selected?.full_name || '')
              setAppointmentPage(1)
            }}>{doctorRecords.map(row => <option key={row.doctor_id}
                                                 value={row.doctor_id}>{row.doctor_id} - {row.full_name}</option>)}</select>}
          {account
            ? <span className="accountChip" title={account.username}>
                <UserRound size={15}/>{account.name}
                <button type="button" onClick={signOut}><LogOut size={15}/>Sign out</button>
              </span>
            : <Link className="signInLink" href="/sign-in"><LogIn size={15}/>Sign in</Link>}
        </div>
      </header>
      <div className="content">
        <div className="heading">
          <div>
            <h1>{page}</h1>
          </div>
        </div>
        {role === 'Manager' && (page === 'Doctor availability' || page === 'Car availability') &&
          <ManagerResourceAvailability
            resourceType={page === 'Doctor availability' ? 'doctor' : 'car'}
            refresh={() => reloadCalendar(value => value + 1)}
          />}
        {loadError && <p role="alert">{loadError}</p>}
        {role !== 'Patient' && !(role === 'Manager' && page === 'Appointments') && page === 'Appointments' &&
            <VisitBoard key={role + actor} {...live} visits={ownVisits as unknown as BoardVisit[]} page={page}/>
        }
        {fleet.error && <p role="alert">{fleet.error}</p>}
        {role === 'Manager' && page === 'Appointments' && <section className="panel managerTime managerUnassignedPanel">
            <div className="panelTitle">
            <h2>Appointments awaiting assignment ({unassignedTotal})</h2>
            <input
              className="assignmentSearch"
              type="search"
              aria-label="Search booking ID"
              placeholder="Search booking ID"
              value={unassignedBookingSearch}
              onChange={event => {
                setUnassignedBookingSearch(event.target.value)
                setUnassignedPage(1)
                setUnassignedLoading(true)
                setUnassignedError('')
              }}
            />
          </div>
          <p className="assignmentHint">Clinic pickups without a patrol car and any appointments without a doctor are listed here.</p>
          {unassignedLoading && <p role="status">Loading unassigned appointments…</p>}
          {unassignedError && <p role="alert">{unassignedError}</p>}
          {assignmentError && <p role="alert">{assignmentError}</p>}
          {!unassignedLoading && !unassignedError && unassignedAppointments.map(appointment => {
            const choice = assignmentChoices[appointment.id] || {doctorId: '', patrolCarId: ''}
            const currentDoctor = doctorRecords.find(record => record.doctor_id === appointment.doctorId)
            const currentCar = patrolCars.find(car => car.patrol_car_id === appointment.car)
            const nearbyDoctors = nearbyDoctorOptions[appointment.patientId ?? -1] || []
            const nearbyCars = nearbyPatrolCarOptions[appointment.patientId ?? -1] || []
            return <div className="assignmentRow timelineRow" key={appointment.id}>
              <div className="managerAppointmentDetails">
                <strong>Booking ID: {appointment.id} · Patient: {patientName(appointment)} (ID: {appointment.patientId})</strong>
                <span>{appointment.day} · {appointment.time} · {appointment.mode}</span>
              </div>
              <label>
                Doctor
                <select
                  aria-label={`Assign doctor to appointment ${appointment.id}`}
                  value={choice.doctorId}
                  disabled={assignmentSavingId !== null}
                  onChange={event => setAssignmentChoices(current => ({
                    ...current,
                    [appointment.id]: {...choice, doctorId: event.target.value},
                  }))}
                >
                  <option value="">Select doctor</option>
                  {currentDoctor && !currentDoctor.is_available &&
                    <option value={currentDoctor.doctor_id}>{currentDoctor.full_name} (ID: {currentDoctor.doctor_id}, unavailable)</option>}
                  {nearbyDoctors.map(record =>
                    <option key={record.doctor_id} value={record.doctor_id}>
                      {record.full_name} (ID: {record.doctor_id}) · {record.clinic_name} · {record.distance_km === null ? 'distance unavailable' : `${record.distance_km.toFixed(1)} km`}
                    </option>
                  )}
                  {nearbyDoctors.length === 0 && <option value="" disabled>No available doctors with a clinic</option>}
                </select>
              </label>
              {appointment.mode === 'Clinic pickup'
                ? <label>
                    Patrol car
                    <select
                      aria-label={`Assign patrol car to appointment ${appointment.id}`}
                      value={choice.patrolCarId}
                      disabled={assignmentSavingId !== null}
                      onChange={event => setAssignmentChoices(current => ({
                        ...current,
                        [appointment.id]: {...choice, patrolCarId: event.target.value},
                      }))}
                    >
                      <option value="">Select patrol car</option>
                      {nearbyCars.map(car =>
                        <option key={car.patrol_car_id} value={car.patrol_car_id}>
                          Car {car.patrol_car_id} · {car.distance_km === null ? 'distance unavailable' : `${car.distance_km.toFixed(1)} km`}
                        </option>
                      )}
                      {currentCar && !currentCar.is_available &&
                        <option value={currentCar.patrol_car_id}>Car {currentCar.patrol_car_id} (unavailable)</option>}
                      {nearbyCars.length === 0 && <option value="" disabled>No available patrol cars</option>}
                    </select>
                  </label>
                : <span>Patrol car not required</span>}
              <label className="assignmentPriority">
                Priority
                <span className={`priorityControl priority-${appointment.priority ?? 1}`}>
                  <select
                    aria-label={`Priority for appointment ${appointment.id}`}
                    value={appointment.priority ?? 1}
                    disabled={priorityUpdateId !== null || assignmentSavingId !== null}
                    onChange={event => updateManagerPriority(appointment.id, Number(event.target.value))}
                  >
                    {[1, 2, 3, 4, 5].map(priority =>
                      <option key={priority} value={priority}>{priority}</option>
                    )}
                  </select>
                </span>
              </label>
              <button
                type="button"
                className="managerEditButton"
                disabled={assignmentSavingId !== null}
                onClick={() => void saveUnassignedAssignment(appointment)}
              >{assignmentSavingId === appointment.id ? 'Saving…' : 'Assign'}</button>
              <ManagerCancelButton appointmentId={appointment.id} onCancelled={() => { setUnassignedLoading(true); setManagerAppointmentsLoading(true); reloadCalendar(current => current + 1) }}/>
            </div>
          })}
          {!unassignedLoading && !unassignedError && unassignedAppointments.length === 0 &&
            <p>{unassignedBookingSearch.trim()
              ? 'No matching booking IDs are waiting for assignment.'
              : 'No upcoming appointments are waiting for assignment.'}</p>}
          <div className="appointmentPagination" aria-label="Unassigned appointment pagination">
            <span>Showing {unassignedTotal ? (unassignedPage - 1) * 10 + 1 : 0}–{Math.min(unassignedPage * 10, unassignedTotal)} of {unassignedTotal}</span>
            <button type="button" disabled={unassignedPage <= 1 || unassignedLoading}
              onClick={() => goToUnassignedPage(unassignedPage - 1)}>Previous</button>
            {unassignedPageNumbers.map((pageNumber, index) => {
              const previousPage = unassignedPageNumbers[index - 1]
              return <span className="pageNumberGroup" key={pageNumber}>
                {previousPage && pageNumber - previousPage > 1 && <span aria-hidden="true">…</span>}
                <button
                  type="button"
                  aria-label={`Go to unassigned appointments page ${pageNumber}`}
                  aria-current={pageNumber === unassignedPage ? 'page' : undefined}
                  className={pageNumber === unassignedPage ? 'currentPage' : ''}
                  disabled={unassignedLoading}
                  onClick={() => goToUnassignedPage(pageNumber)}
                >{pageNumber}</button>
              </span>
            })}
            <button type="button" disabled={unassignedPage >= unassignedTotalPages || unassignedLoading}
              onClick={() => goToUnassignedPage(unassignedPage + 1)}>Next</button>
          </div>
        </section>}
        {role === 'Manager' && page === 'Appointments' && <section className="panel managerTime managerUnassignedPanel">
          <div className="panelTitle">
            <h2>Appointments ({managerTotal})</h2>
            <input
              className="assignmentSearch"
              type="search"
              aria-label="Search appointments by booking ID"
              placeholder="Search booking ID"
              value={managerBookingSearch}
              onChange={event => {
                setManagerBookingSearch(event.target.value)
                setManagerPage(1)
                setManagerAppointmentsLoading(true)
                setManagerAppointmentsError('')
              }}
            />
          </div>
          {managerAppointmentsLoading && <p role="status">Loading appointments…</p>}
          {managerAppointmentsError && <p role="alert">{managerAppointmentsError}</p>}
          {priorityUpdateError && <p role="alert">{priorityUpdateError}</p>}
          {!managerAppointmentsLoading && !managerAppointmentsError && sortedManagerAppointments.map(v =>
            <div className="managerAppointmentRow timelineRow" key={v.id}>
              <div className="managerAppointmentDetails">
                <strong>Patient: {patientName(v)} (ID: {v.patientId}) · Doctor: {v.doctor} (ID: {v.doctorId})</strong>
                <span>Booking ID: {v.id}{v.car != null && <> · Patrol car ID: {v.car}</>} · {v.day} · {v.time} · {v.mode} · {phase(v)} ·{' '}
                  <span className={`priorityControl priority-${v.priority ?? 1}`}>
                    <b>Priority</b>
                    <select
                      aria-label={`Priority for appointment ${v.id}`}
                      value={v.priority ?? 1}
                      disabled={priorityUpdateId !== null || managerEditSaving}
                      onChange={event => updateManagerPriority(v.id, Number(event.target.value))}
                    >
                      {[1, 2, 3, 4, 5].map(priority =>
                        <option key={priority} value={priority}>{priority}</option>
                      )}
                    </select>
                  </span>
                </span>
              </div>
              {editingManagerAppointmentId === v.id
                ? <form className="managerAppointmentEditor" onSubmit={event => {
                    event.preventDefault()
                    void saveManagerAppointment(v.id)
                  }}>
                    <label>
                      Date
                      <input
                        type="date"
                        required
                        value={managerEditDate}
                        onChange={event => setManagerEditDate(event.target.value)}
                      />
                    </label>
                    <label>
                      Time
                      <input
                        type="time"
                        required
                        value={managerEditTime}
                        onChange={event => setManagerEditTime(event.target.value)}
                      />
                    </label>
                    <label>
                      Doctor
                      <select
                        required
                        value={managerEditDoctorId ?? ''}
                        onChange={event => setManagerEditDoctorId(Number(event.target.value))}
                      >
                        {doctorRecords.map(record =>
                          <option key={record.doctor_id} value={record.doctor_id}>
                            {record.full_name} (ID: {record.doctor_id})
                          </option>
                        )}
                      </select>
                    </label>
                    <div className="managerAppointmentEditorActions">
                      <button type="submit" disabled={managerEditSaving}>
                        {managerEditSaving ? 'Saving…' : 'Save'}
                      </button>
                      <button
                        type="button"
                        className="managerEditButton managerActionIconButton"
                        aria-label="Cancel editing"
                        title="Cancel editing"
                        disabled={managerEditSaving}
                        onClick={() => {
                          setEditingManagerAppointmentId(null)
                          setManagerEditError('')
                        }}
                      ><X size={17} aria-hidden="true"/></button>
                    </div>
                    {managerEditError && <p role="alert">{managerEditError}</p>}
                  </form>
                : <div style={{ display: 'flex', gap: 8 }}>
                    {v.mode === 'Clinic pickup' && v.car != null &&
                      <button type="button" className="managerEditButton managerActionIconButton"
                        aria-expanded={routeMapAppointmentId === v.id}
                        aria-label={routeMapAppointmentId === v.id ? 'Hide route map' : 'Show route map'}
                        title={routeMapAppointmentId === v.id ? 'Hide map' : 'Route map'}
                        onClick={() => setRouteMapAppointmentId(routeMapAppointmentId === v.id ? null : v.id)}>
                        {routeMapAppointmentId === v.id
                          ? <EyeOff size={17} aria-hidden="true"/>
                          : <Route size={17} aria-hidden="true"/>}
                      </button>}
                    <button
                      type="button"
                      className="managerEditButton managerActionIconButton"
                      aria-label="Edit appointment"
                      title="Edit appointment"
                      onClick={() => {
                      setEditingManagerAppointmentId(v.id)
                      setManagerEditDate(v.day)
                      setManagerEditTime(v.time)
                      setManagerEditDoctorId(v.doctorId ?? null)
                      setManagerEditError('')
                    }}><Pencil size={17} aria-hidden="true"/></button>
                    <ManagerCancelButton appointmentId={v.id} onCancelled={() => { setUnassignedLoading(true); setManagerAppointmentsLoading(true); reloadCalendar(current => current + 1) }}/>
                  </div>}
              {routeMapAppointmentId === v.id && <AppointmentRouteMap appointmentId={v.id}/>}
            </div>)}
          {!managerAppointmentsLoading && !managerAppointmentsError && managerAppointments.length === 0 &&
            <p>{managerBookingSearch.trim()
              ? 'No appointments match that booking ID.'
              : 'No appointments from today onward.'}</p>}
          <div className="appointmentPagination" aria-label="Appointment pagination">
            <span>Showing {managerTotal ? (managerPage - 1) * managerPageSize + 1 : 0}–{Math.min(managerPage * managerPageSize, managerTotal)} of {managerTotal}</span>
            <button type="button" disabled={managerPage <= 1 || managerAppointmentsLoading}
              onClick={() => goToManagerPage(managerPage - 1)}>Previous</button>
            {managerPageNumbers.map((pageNumber, index) => {
              const previousPage = managerPageNumbers[index - 1]
              return <span className="pageNumberGroup" key={pageNumber}>
                {previousPage && pageNumber - previousPage > 1 && <span aria-hidden="true">…</span>}
                <button
                  type="button"
                  aria-label={`Go to page ${pageNumber}`}
                  aria-current={pageNumber === managerPage ? 'page' : undefined}
                  className={pageNumber === managerPage ? 'currentPage' : ''}
                  disabled={managerAppointmentsLoading}
                  onClick={() => goToManagerPage(pageNumber)}
                >{pageNumber}</button>
              </span>
            })}
            <button type="button" disabled={managerPage >= managerTotalPages || managerAppointmentsLoading}
              onClick={() => goToManagerPage(managerPage + 1)}>Next</button>
          </div>
        </section>}
        {page === 'Appointments' && role !== 'Manager' &&
          <section className="panel">
              <div className="tabs">{['All', 'Clinic pickup', 'Online consultation'].map(s => <button
                className={s === filter ? 'chosen' : ''} onClick={() => {
                  U(s)
                  setAppointmentPage(1)
                }} key={s}>{s}</button>)}</div>
              {appointmentLoadError?.patientId === pi && <p role="alert">{appointmentLoadError.message}</p>}
              {patientAppointmentsLoading && <p role="status">Loading appointments…</p>}
              {role !== 'Patient' && appointmentApiLoading && <p role="status">Loading appointments…</p>}
              {ownVisits.filter(v => role === 'Doctor' || filter === 'All' || v.mode === filter).sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time)).map(v => visitCard(v, role !== 'Doctor' && phase(v)==='Planned'))}{!patientAppointmentsLoading && appointmentLoadError?.patientId !== pi &&
                !ownVisits.some(v => filter === 'All' || v.mode === filter) && <p>No matching appointments.</p>}
              {role === 'Doctor' && <div className="appointmentPagination" aria-label="Appointment pagination">
                <button type="button" disabled={appointmentPage <= 1 || appointmentApiLoading} onClick={() => goToAppointmentPage(appointmentPage - 1)}>Previous</button>
                {appointmentPageNumbers.map((pageNumber, index) => {
                  const previousPage = appointmentPageNumbers[index - 1]
                  return <span className="pageNumberGroup" key={pageNumber}>
                    {previousPage && pageNumber - previousPage > 1 && <span aria-hidden="true">…</span>}
                    <button
                      type="button"
                      aria-label={`Go to page ${pageNumber}`}
                      aria-current={pageNumber === appointmentPage ? 'page' : undefined}
                      className={pageNumber === appointmentPage ? 'currentPage' : ''}
                      disabled={appointmentApiLoading}
                      onClick={() => goToAppointmentPage(pageNumber)}
                    >{pageNumber}</button>
                  </span>
                })}
                <button type="button" disabled={appointmentPage >= appointmentTotalPages || appointmentApiLoading} onClick={() => goToAppointmentPage(appointmentPage + 1)}>Next</button>
              </div>}</section>}
        {page === 'Medical records' && role === 'Doctor' && doctorId &&
          <DoctorVisitHistory key={`${doctorId}-${revision}`} doctorId={doctorId} onNewAssessment={() => go('Consultation')}/>}
        {page === 'Medical records' && role !== 'Doctor' && <section className="panel">
          <div className="panelTitle">
            <h2>Visit history</h2>
            {role === 'Patient' && <label className="recordSearch">
              <Search size={16} aria-hidden="true"/>
              <input type="search" value={recordSearch} onChange={event => setRecordSearch(event.target.value)}
                placeholder="Appointment ID #" aria-label="Search by appointment ID"/>
            </label>}
          </div>
          {recordList}
        </section>}
        {page==='Pickup dispatch'&&<Fleet cars={fleet.rows}/>}
        {page === 'Database' && role === 'Admin' && <DatabaseConsole role={role}/>}
        {role==='Manager' && page==='Evidence retention' && <EvidenceRetention/>}
        {page==='Access log'&&<AuditTrail role={role}/>}
        {page === 'My profile' && role === 'Patient' &&
            <Profile key={pi} patientId={String(pi)} onSave={(n) => {
              setPatientRecords(current => current.map(patient =>
                patient.patient_id === pi ? {...patient, full_name: n} : patient))
              Z('Profile saved')
            }}/>}
        {page === 'Patient map' && role === 'Patient' && <PatientMap
          key={pi}
          patientId={String(pi)}
          onGoToProfile={() => go('My profile')}
        />}
        {showCareOperationsWorkspace && <CareOperationsWorkspace
          key={`${role}-${actor}`}
          role={role as 'Patient' | 'Doctor' | 'Manager'}
          page={page}
          actor={liveActor}
          revision={revision}
          refresh={() => reloadCalendar(value => value + 1)}
          notify={Z}
        />}
        <footer><ShieldCheck size={14}/> Database-backed care workspace <i/> PostgreSQL</footer>
      </div>
    </main>
    {toast && <div role="status" className="toast"><Check size={16}/>{toast}</div>}</div>
}
