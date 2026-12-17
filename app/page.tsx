'use client'
import { Week, slot, carFor, district, Schedule } from './Week'
import { Dispatch } from './Dispatch'
import { CareLists } from './CareLists'
import { Profile } from './Profile'
import caseEvents from './caseEvents.json'
import Relations from './Relations'
import { Model } from './Model'
import { PatientMap } from './PatientMap'
import { useState, useEffect } from 'react'
import {
  Activity,
  CalendarDays,
  CalendarPlus,
  Video,
  CarFront,
  ChevronRight,
  Plus,
  FileText,
  LayoutDashboard,
  MapPinned,
  UserRound,
  Check,
  Menu,
  X,
  ClipboardList,
  HeartPulse,
  FolderOpen,
  ShieldCheck,
  Route,
} from 'lucide-react'

type Visit = {
  id: number,
  day: string,
  time: string,
  doctor: string,
  mode: string,
  car: number | null,
  patient?: string
}
type PatientOption = {
  patient_id: number
  full_name: string
}
type DoctorOption = {
  doctor_id: number
  full_name: string
  specialty: string
  is_available: boolean
}
type Note = {
  title: string,
  day: string,
  doctor: string,
  body: string,
  reason?: string,
  symptoms?: string,
  secret?: boolean,
  patient?: string
}
const localDay = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
const fmt = (s: string, opt: Intl.DateTimeFormatOptions) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', opt)
const clinic = 'Hsinchu Community Clinic';

function Town() {
  return <div className="town" aria-hidden="true">
    <div className="sun"/>
    <div className="cloud"/>
    <div className="cloud second"/>
    <div className="hill"/>
    <div className="hill two"/>
    <div className="ground"/>
    <div className="building left">{Array.from({length: 9}, (_, i) => <i key={i}/>)}</div>
    <div className="building right">{Array.from({length: 6}, (_, i) => <i key={i}/>)}</div>
    <div className="clinic"><b>✚</b>
      <div className="awning"/>
      <div className="door"/>
    </div>
    <div className="tree"/>
    <div className="tree small"/>
    <div className="van"><i/><b>✚</b></div>
  </div>
}

export default function App() {
  const addDays = (base: string, n: number) => {
    const x = new Date(base + 'T12:00:00');
    x.setDate(x.getDate() + n);
    return [x.getFullYear(), String(x.getMonth() + 1).padStart(2, '0'), String(x.getDate()).padStart(2, '0')].join('-')
  }
  const [role, R] = useState('Patient'), [page, P] = useState('Overview'), [modal, M] = useState(''), [mobile, S] = useState(false), [vis, V] = useState<Visit[]>([]), [notes, N] = useState<Note[]>([]), [ready, Q] = useState(false), [name, A] = useState('Maya Lin'), [addr, B] = useState('18 Guangfu Road, Hsinchu'), [mode, T] = useState('Clinic pickup'), [date, D] = useState(''), [time, H] = useState('09:30'), [doc, J] = useState(''), [edit, E] = useState(0), [err, F] = useState(''), [sel, K] = useState<Note | null>(null), [filter, U] = useState('All'), [toast, Z] = useState(''), [confirm, C] = useState(0)
  const [today, setToday] = useState(''), [currentTime, setCurrentTime] = useState('')
  const [restrict, setRestrict] = useState(false)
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
  const [pi, PI] = useState(1), [patientFor, PF] = useState(''), [carOwner, CO] = useState('Car 12'), [weekly, W] = useState<Schedule>({}), [logs, LG] = useState<{
    user_id: string,
    actor: string,
    action: string,
    record: string,
    at: string
  }[]>([])
  const [doctorRecords, setDoctorRecords] = useState<DoctorOption[]>([])
  const [doctorId, setDoctorId] = useState<number | null>(null)
  const [doctor, chooseDoctor] = useState('')
  const doctors = doctorRecords.map(row => row.full_name)
  const patients = patientRecords.map(patient => patient.full_name)
  const activePatient = patientRecords.find(patient => patient.patient_id === pi)?.full_name || patients[0] || name
  useEffect(() => {
    const controller = new AbortController()

    fetch('/api/patients', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Patient API returned an error')
        return response.json() as Promise<PatientOption[]>
      })
      .then(rows => {
        if (!rows.length) throw new Error('No patients were returned')
        const sortedRows = [...rows].sort((a, b) => a.patient_id - b.patient_id)
        setPatientRecords(sortedRows)
        PI(current => sortedRows.some(patient => patient.patient_id === current) ? current : sortedRows[0].patient_id)
        PF(current => sortedRows.some(patient => patient.full_name === current) ? current : sortedRows[0].full_name)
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
          J(current => rows.some(row => row.full_name === current) ? current : rows[0].full_name)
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
    try {
      LG(JSON.parse(localStorage.getItem('careway:audit') || '[]'))
    } catch {
    }
  }, [])
  useEffect(() => {
    if (role !== 'Doctor') return
    if (!doctorId) return
    const controller = new AbortController()
    fetch(`/api/doctors/${doctorId}/availability`, {signal: controller.signal})
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Unable to load availability')))
      .then((rows: {available_day: string; start_hour: string}[]) => {
        const slots = rows.map(row => {
          const date = new Date(row.available_day + 'T12:00:00')
          const weekday = (date.getDay() + 6) % 7
          const time = row.start_hour.slice(0, 5)
          return `${weekday}/${time}`
        })
        W(current => ({...current, [doctor]: Array.from(new Set(slots))}))
      })
      .catch(error => {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.warn('Could not load doctor availability', error)
        }
      })
    return () => controller.abort()
  }, [role, doctorId, doctor])
  useEffect(() => {
    if (role !== 'Admin') return
    const controller = new AbortController()
    Promise.all(['12', '14'].map(async patrolCarId => {
      const response = await fetch(`/api/patrol-cars/${patrolCarId}/schedule`, {signal: controller.signal})
      if (!response.ok) throw new Error('Unable to load patrol car schedule')
      const rows = await response.json() as {operation_day: string; hours_available: number}[]
      const slots = rows.flatMap(row => {
        const date = new Date(row.operation_day + 'T12:00:00')
        const weekday = (date.getDay() + 6) % 7
        return Array.from({length: 9}, (_, index) => index + 9)
          .slice(0, Math.min(9, Math.ceil(Number(row.hours_available))))
          .map(hour => `${weekday}/${String(hour).padStart(2, '0')}:00`)
      })
      return [`Car ${patrolCarId}`, Array.from(new Set(slots))] as [string, string[]]
    })).then(entries => {
      W(current => ({...current, ...Object.fromEntries(entries)}))
    }).catch(error => {
      if (error instanceof Error && error.name !== 'AbortError') {
        console.warn('Could not load patrol car schedules', error)
      }
    })
    return () => controller.abort()
  }, [role])
  const setWeek = async (owner: string, values: string[]) => {
    const updated = {...weekly, [owner]: values};
    W(updated);
    localStorage.setItem('careway:weekly', JSON.stringify(updated))

    try {
      const selectedDoctorId = doctorRecords.find(row => row.full_name === owner)?.doctor_id
      if (selectedDoctorId) {
        const today = new Date()
        const requests: Promise<Response>[] = []
        for (let week = 0; week < 12; week++) {
          for (const key of values) {
            const [weekday, time] = key.split('/')
            const date = new Date(today)
            date.setHours(12, 0, 0, 0)
            date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + Number(weekday) + week * 7)
            const day = localDay(date)
            const [hour, minute] = time.split(':').map(Number)
            const end = `${String(hour + 1).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
            requests.push(fetch(`/api/doctors/${selectedDoctorId}/availability`, {
              method: 'PUT',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({available_day: day, start_hour: time, end_hour: end, availability_type: 'consultation'}),
            }))
          }
        }
        await Promise.all(requests)
      } else if (owner.startsWith('Car ')) {
        const patrolCarId = owner.replace('Car ', '')
        const today = new Date()
        for (let week = 0; week < 12; week++) {
          for (let weekday = 0; weekday < 6; weekday++) {
            const date = new Date(today)
            date.setHours(12, 0, 0, 0)
            date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + weekday + week * 7)
            const hours = values.filter(key => key.startsWith(`${weekday}/`)).length
            if (!hours) continue
            await fetch(`/api/patrol-cars/${patrolCarId}/schedule`, {
              method: 'PUT',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({operation_day: localDay(date), hours_available: hours}),
            })
          }
        }
      }
    } catch (error) {
      console.warn('Could not persist schedule to the database', error)
    }
  }
  const audit = (record: string, action: string) => {
    const actor = role === 'Patient' ? activePatient : role === 'Doctor' ? doctor : role === 'Admin' ? 'Nora Chen' : role;
    const user_id = role === 'Patient' ? 'P' + pi : role === 'Doctor' && doctorId ? 'D' + doctorId : role === 'Admin' ? '389' : 'M1';
    const data = [{
      actor,
      user_id,
      action,
      record,
      at: new Date().toISOString()
    }, ...JSON.parse(localStorage.getItem('careway:audit') || '[]')];
    LG(data);
    localStorage.setItem('careway:audit', JSON.stringify(data))
  }
  useEffect(() => {
    if (today && !ready) Q(true)
  }, [today, ready])
  useEffect(() => {
    if (role !== 'Patient') return

    const controller = new AbortController()
    const patientId = pi

    fetch(`/api/patients/${patientId}/appointments`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Appointment API returned an error')
        return response.json()
      })
      .then((rows: {
        appointment_id: number
        scheduled_start: string
        scheduled_end: string
        priority: number
        status: string | null
        doctor_id: number
        doctor_name: string
        specialty: string
        patrol_car_id: number | null
      }[]) => {
        const databaseVisits: Visit[] = rows.map(row => {
          const [day, scheduledTime] = row.scheduled_start.split(' ')
          return {
            id: row.appointment_id,
            day,
            time: scheduledTime.slice(0, 5),
            doctor: row.doctor_name,
            mode: row.patrol_car_id ? 'Clinic pickup' : 'Online consultation',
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
  }, [role, pi, activePatient])
  useEffect(() => {
    if (role === 'Patient') return
    const controller = new AbortController()
    setAppointmentApiLoading(true)
    const url = role === 'Doctor' && doctorId
      ? `/api/doctors/${doctorId}/appointments?start=2020-01-01T00:00:00&end=2030-12-31T23:59:59`
      : '/api/appointments'

    fetch(url, {signal: controller.signal})
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Appointment API returned an error')))
      .then((rows: {
        appointment_id: number
        scheduled_start: string
        scheduled_end: string
        priority: number
        status?: string | null
        patient_id: number
        patient_name?: string
        doctor_id: number
        doctor_name?: string
        patrol_car_id: number | null
      }[]) => {
        setDatabaseRoleVisits(rows.map(row => {
          const [day, scheduledTime] = row.scheduled_start.split(' ')
          return {
            id: row.appointment_id,
            day,
            time: scheduledTime?.slice(0, 5) || '00:00',
            doctor: row.doctor_name || doctorRecords.find(item => item.doctor_id === row.doctor_id)?.full_name || `Doctor ${row.doctor_id}`,
            mode: row.patrol_car_id ? 'Clinic pickup' : 'Online consultation',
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
  }, [role, doctorId, doctorRecords, patientRecords])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => Z(''), 3500);
      return () => clearTimeout(t)
    }
  }, [toast])
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        M('');
        S(false)
      }
    }

    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const [period, setPeriod] = useState('All periods'), [query, setQuery] = useState('')
  const patientName = (v: { patient?: string }) => v.patient || name

  const admins = ['Nora Chen', 'Clinic coordinator']
  const ownVisits = role === 'Patient'
    ? databasePatientVisits?.patientId === pi ? databasePatientVisits.visits : []
    : databaseRoleVisits
  const patientAppointmentsLoading = role === 'Patient' && databasePatientVisits?.patientId !== pi &&
    appointmentLoadError?.patientId !== pi
  const [now, tick] = useState(0)
  useEffect(() => {
    const updateTime = (initialize = false) => {
      const current = new Date();
      tick(current.getTime());
      setToday(localDay(current));
      setCurrentTime(current.toTimeString().slice(0, 5));
      if (initialize) D(addDays(localDay(current), 1))
    };
    updateTime(true);
    const t = setInterval(updateTime, 15000);
    return () => clearInterval(t)
  }, [])
  const phase = (v: Visit) => {
    const start = new Date(v.day + 'T' + v.time).getTime();
    return now < start ? 'Planned' : now < start + 30 * 60000 ? 'Current' : 'Past'
  }
  const go = (p: string) => {
      P(p);
      S(false);
      U('All')
    }, book = (m = 'Clinic pickup', v?: Visit) => {
      T(m);
      PF(v ? patientName(v) : activePatient);
      D('');
      H('');
      J(v?.doctor || doctors[0]);
      E(v?.id || 0);
      F('');
      M('book')
    },
    next = ownVisits.filter(v => today && currentTime && v.day + 'T' + v.time >= today + 'T' + currentTime).sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time)),
    first = next[0],
    visibleNotes = notes.filter(n => role === 'Manager' ? !n.secret : role === 'Doctor' ? n.doctor === doctor : role === 'Patient' && !n.secret && patientName(n) === activePatient)
  const menus = role === 'Manager' ? ['Overview', 'Appointments', 'People directory', 'Medical records', 'Pickup dispatch', 'Database', 'Access log', 'Care directory'] : role === 'Patient' ? ['Overview', 'Appointments', 'Medical records', 'My profile', 'Patient map', 'My health', 'Care details'] : role === 'Doctor' ? ['Overview', 'Appointments', 'Medical records', 'Clinical workspace', 'Weekly availability'] : ['Overview', 'Appointments', 'Pickup dispatch', 'Operations', 'Car schedule', 'Access log'];
  const icons = [LayoutDashboard, CalendarDays, role === 'Admin' ? Route : FolderOpen, UserRound, Route, ClipboardList, ShieldCheck, FolderOpen]
  const candidateIndex = Math.max(0, patients.indexOf(patientFor)),
    candidateCar = mode === 'Clinic pickup' ? carFor(candidateIndex) : null
  const available = (d: string, t: string) => {
    if (!d || !t || new Date(d + 'T' + t).getTime() <= Date.now()) return false;
    const key = slot(d, t);
    return weekly[doc]?.includes(key) && (!candidateCar || weekly['Car ' + candidateCar]?.includes(key)) && !vis.some(v => v.id !== edit && v.day === d && Math.abs(new Date(d + 'T' + v.time).getTime() - new Date(d + 'T' + t).getTime()) < 1800000 && (v.doctor === doc || patientName(v) === patientFor || (candidateCar !== null && candidateCar === v.car)))
  }
  const save = async () => {
    if (!available(date, time)) {
      F('Select an available time from the weekly calendar.');
      return
    }
    const patientId = patientRecords.find(patient => patient.full_name === patientFor)?.patient_id
      || (role === 'Patient' ? pi : 1)
    const selectedDoctorId = doctorRecords.find(row => row.full_name === doc)?.doctor_id
    if (!selectedDoctorId) {
      F('Select a doctor loaded from the database.')
      return
    }
    const scheduledStart = `${date} ${time}:00`
    const [hour, minute] = time.split(':').map(Number)
    const endHour = String(hour + 1).padStart(2, '0')
    const scheduledEnd = `${date} ${endHour}:${String(minute).padStart(2, '0')}:00`

    try {
      const url = edit
        ? `/api/appointments/${edit}`
        : '/api/appointments'
      const response = await fetch(url, {
        method: edit ? 'PATCH' : 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          patient_id: patientId,
          doctor_id: selectedDoctorId,
          scheduled_start: scheduledStart,
          scheduled_end: scheduledEnd,
          priority: 1,
          patrol_car_id: candidateCar,
        }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || 'Unable to save appointment')

      V([...vis.filter(v => v.id !== edit), {
        id: edit || result.appointment_id || Date.now(),
        day: date,
        time,
        doctor: doc,
        mode,
        patient: patientFor === name ? undefined : patientFor,
        car: candidateCar
      }]);
      M('');
      Z(edit ? 'Appointment updated' : 'Appointment confirmed')
    } catch (error) {
      F(error instanceof Error ? error.message : 'Unable to save appointment')
    }
  }
  const managerTimeline = <section className="panel managerTime">
    <div className="panelTitle"><h2>Clinic visit timeline</h2></div>
    <div className="tabs">{['All periods', 'Planned', 'Current', 'Past'].map(t => <button key={t}
                                                                                          className={period === t ? 'chosen' : ''}
                                                                                          onClick={() => setPeriod(t)}>{t} ({vis.filter(v => t === 'All periods' || phase(v) === t).length})</button>)}</div>
    {vis.filter(v => period === 'All periods' || phase(v) === period).sort((a, b) => (b.day + b.time).localeCompare(a.day + a.time)).map(v =>
      <div className="timelineRow" key={v.id}>
        <strong>{patientName(v)} · {v.doctor}</strong><span>{v.day} · {v.time} · {v.mode} · {phase(v)}</span>
      </div>)}{!vis.some(v => period === 'All periods' || phase(v) === period) && <p>No visits in this period.</p>}
  </section>
  const showNote = (n: Note) => {
    audit(n.secret ? 'Restricted assessment' : n.title, 'viewed');
    K(n);
    M('note')
  };
  const recordList = <div>{visibleNotes.map((n, i) => <button className="record" key={i} onClick={() => showNote(n)}>
    <span
      className="fileIcon"><FileText/></span><span><strong>{n.secret && role !== 'Doctor' ? 'Restricted assessment' : n.title}</strong><small>{n.doctor} · {fmt(n.day, {
    month: 'short',
    day: 'numeric'
  })}</small></span><ChevronRight size={16}/></button>)}</div>
  const visitCard = (v: Visit, actions = false) => <div className="visit" key={v.id}>
    <div className="datebox"><small>{fmt(v.day, {month: 'short'})}</small><b>{fmt(v.day, {day: 'numeric'})}</b></div>
    <div className="vinfo">
      <strong>{v.mode}</strong><small>{v.doctor} · {v.time}</small><small>{v.car ? clinic : 'Online appointment'}</small>
    </div>
    {actions && <div className="actions">
        <button onClick={() => book(v.mode, v)}>Reschedule</button>
        <button onClick={() => {
          C(v.id);
          M('cancel')
        }}>Cancel
        </button>
    </div>}</div>
  return <div className="shell">
    <aside className={mobile ? 'open' : ''}>
      <div className="brand"><span className="brandIcon"><Activity size={26}/></span>Careway</div>
      <div className="workspace"><span className="miniCross">✚</span> Care workspace</div>
      <label className="caption">WORKSPACE</label>
      <nav>{menus.map((m, i) => {
        const I = m === 'Patient map' ? MapPinned : icons[i];
        return <button key={m} className={page === m ? 'active' : ''} onClick={() => go(m)}><I size={18}/>{m}</button>
      })}</nav>
      <div className="sideBottom"><label htmlFor="role" className="caption">DEMO WORKSPACE</label><select id="role"
                                                                                                          value={role}
                                                                                                          onChange={e => {
                                                                                                            R(e.target.value);
                                                                                                            M('');
                                                                                                            K(null);
                                                                                                            setPeriod('All periods');
                                                                                                            setQuery('');
                                                                                                            go('Overview')
                                                                                                          }}>{['Patient', 'Doctor', 'Admin', 'Manager'].map(r =>
        <option key={r}>{r}</option>)}</select>{role === 'Patient' &&
          <label className='demoIdentity'>Demo patient<select value={pi}
                    onChange={e => {
                      PI(Number(e.target.value));
                      M('');
                      K(null)
                    }}>
              {patientRecords.map(patient => <option value={patient.patient_id} key={patient.patient_id}>
                {patient.patient_id} - {patient.full_name}
              </option>)}
            </select></label>}{role === 'Patient' && patientLoadError &&
          <small role="status">Database unavailable; showing demo patients.</small>}{role === 'Doctor' &&
                <label className="demoIdentity">Doctor<select value={doctorId ?? ''} onChange={e => {
                  const id = Number(e.target.value)
                  const selected = doctorRecords.find(row => row.doctor_id === id)
                  setDoctorId(id)
                  chooseDoctor(selected?.full_name || '')
                  M('');
                  K(null)
                }}>{doctorRecords.map(row => <option key={row.doctor_id} value={row.doctor_id}>{row.full_name}</option>)}</select></label>}
              <div className="account"><span
                className="avatar">{role === 'Patient' ? activePatient.split(' ').map(x => x[0]).join('').slice(0, 2) : role[0]}</span><span><strong>{role === 'Patient' ? activePatient : role === 'Doctor' ? doctor : role === 'Manager' ? 'Care manager' : 'Nora Chen'}</strong><small>{role} account</small></span>
        </div>
      </div>
    </aside>
    {mobile && <button aria-label="Close menu" className="scrim" onClick={() => S(false)}/>}
    <main>
      <header>
        <div>
          <button className="mobileBtn" aria-label="Open menu" onClick={() => S(true)}><Menu/></button>
          <span>{role} portal</span><ChevronRight size={14}/><b>{page}</b></div>
        <span className="date"><CalendarDays size={16}/>{today ? fmt(today, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        }) : ''}</span></header>
      <div className="content">
        <div className="heading">
          <div>
            <div className="eyebrow"><i/>{role.toUpperCase()} WORKSPACE</div>
            <h1>{page === 'Overview' ? (role === 'Patient' ? 'Care overview' : role === 'Doctor' ? 'Clinical overview' : role === 'Manager' ? 'Manager overview' : 'Dispatch overview') : page}</h1>
            <p>{page === 'Overview' ? (role === 'Patient' ? 'Your appointments, records, and care services in one place.' : role === 'Doctor' ? 'Review scheduled consultations and visit records.' : role === 'Manager' ? 'Review people and visits across the entire clinic.' : 'Coordinate clinic pickups and review the visit schedule.') : page === 'Appointments' ? 'Review and manage scheduled visits.' : page === 'Medical records' ? 'Consultation notes and visit summaries.' : page === 'People directory' ? 'Browse every patient, doctor and administrator in the demo clinic.' : page === 'Care details' ? 'Manage your treatments, account and emergency locations.' : page === 'Care directory' ? 'Review treatments, user accounts and emergency locations across patients.' : page === 'Weekly availability' ? 'Set the hours patients can book each week.' : page === 'Car schedule' ? 'Set recurring coverage hours for each district.' : page === 'Access log' ? 'Review actions by account and time.' : page === 'My health' ? 'Your conditions, treatments, visits and linked records.' : page === 'Patient map' ? 'View your saved current location on OpenStreetMap.' : page === 'Clinical workspace' ? 'Your assigned patients, clinical encounters and practice schedule.' : page === 'Operations' ? 'Patrol crews, service areas, equipment and transport schedules.' : page === 'Database' ? 'Explore the healthcare ERD and sample data.' : page === 'My profile' ? 'Manage your patient information and pickup location.' : 'Upcoming clinic pickups in scheduled order.'}</p>
          </div>
          {(role !== 'Doctor' && (page === 'Overview' || page === 'Appointments')) &&
              <button className="primary" onClick={() => book()}><Plus size={17}/>Book appointment</button>}</div>
        {page === 'People directory' && role === 'Manager' &&
            <section className="panel form"><label>Search people<input value={query}
                                                                       onChange={e => setQuery(e.target.value)}
                                                                       placeholder="Name or role"/></label>{[['Patients', patients], ['Doctors', doctors], ['Administrators', admins]].map(([group, list]) =>
              <section key={String(group)}>
                <h2>{group} ({list.length})</h2>{(list as string[]).filter(x => (group + ' ' + x).toLowerCase().includes(query.toLowerCase())).map(x =>
                <div className="timelineRow" key={x}>
                  <strong>{x}</strong><span>{group === 'Administrators' ? 'Clinic administration' : vis.filter(v => group === 'Doctors' ? v.doctor === x : patientName(v) === x).length + ' appointment(s)'}</span>
                </div>)}</section>)}</section>}
        {page === 'Overview' && <>{role === 'Manager' && managerTimeline}
            <section className="hero"><Town/>
                <div className="heroText"><span className="heroLabel"><CalendarDays size={15}/>NEXT APPOINTMENT</span>
                    <h2>{first ? first.mode : 'No upcoming visits'}</h2>
                    <div className="heroMeta">{first ? <>{fmt(first.day, {
                      weekday: 'long',
                      month: 'short',
                      day: 'numeric'
                    })} <b>·</b> {first.time}</> : 'Your next appointment will appear here.'}</div>
                  {first && <button className="heroLink" onClick={() => {
                    E(first.id);
                    M('detail')
                  }}>View appointment <ChevronRight size={15}/></button>}</div>
            </section>
            <div className="sectionTitle"><h2>Quick actions</h2></div>
            <div
                className="quick">{(role === 'Patient' ? [[CarFront, 'Clinic pickup', 'Arrange a ride to your clinic', () => book()], [Video, 'Online consultation', 'Schedule a remote visit', () => book('Online consultation')], [HeartPulse, 'My health', 'View conditions and treatments', () => go('My health')]] : role === 'Doctor' ? [[CalendarDays, 'Visit schedule', 'See upcoming appointments', () => go('Appointments')], [ClipboardList, 'New assessment', 'Document a consultation', () => {
              setRestrict(false);
              M('newnote')
            }], [FolderOpen, 'Medical records', 'Review visit history', () => go('Medical records')]] : [[CarFront, 'Pickup dispatch', 'Review assigned vehicles', () => go('Pickup dispatch')], [CalendarPlus, 'Book a visit', 'Reserve a time slot', () => book()], [CalendarDays, 'Visit schedule', 'Review appointments', () => go('Appointments')]]).map(([Icon, title, sub, fn]: any, i) =>
              <button key={title} className="quickCard" onClick={fn}>
                <div className={'tileIcon i' + i}><Icon size={23}/></div>
                <strong>{title}</strong><small>{sub}</small><ChevronRight className="edge" size={16}/></button>)}</div>
            <div className="lower">
                <section className="panel">
                    <div className="panelTitle"><h2>Upcoming visits</h2>
                        <button onClick={() => go('Appointments')}>View all</button>
                    </div>
                  {next.slice(0, 2).map(v => visitCard(v))}{!next.length && <p>No upcoming appointments.</p>}</section>
                <section className="panel">
                    <div className="panelTitle"><h2>{role === 'Admin' ? 'Pickup queue' : 'Recent records'}</h2>
                        <button onClick={() => go(role === 'Admin' ? 'Pickup dispatch' : 'Medical records')}>View all
                        </button>
                    </div>
                  {role === 'Admin' ? next.filter(v => v.car).slice(0, 2).map(v => visitCard(v)) : recordList}</section>
            </div>
        </>}
        {role === 'Manager' && page === 'Appointments' && managerTimeline}{page === 'Appointments' &&
          <section className="panel">
              <div className="tabs">{['All', 'Clinic pickup', 'Online consultation'].map(s => <button
                className={s === filter ? 'chosen' : ''} onClick={() => U(s)} key={s}>{s}</button>)}</div>
            {appointmentLoadError?.patientId === pi && <p role="alert">{appointmentLoadError.message}</p>}
            {patientAppointmentsLoading && <p role="status">Loading appointments…</p>}
            {role !== 'Patient' && appointmentApiLoading && <p role="status">Loading appointments…</p>}
            {ownVisits.filter(v => filter === 'All' || v.mode === filter).sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time)).map(v => visitCard(v, role !== 'Doctor'))}{!patientAppointmentsLoading && appointmentLoadError?.patientId !== pi &&
              !ownVisits.some(v => filter === 'All' || v.mode === filter) && <p>No matching appointments.</p>}</section>}
        {page === 'Medical records' && <section className="panel">
            <div className="panelTitle"><h2>Visit history</h2>{role === 'Doctor' && <button onClick={() => {
              setRestrict(false);
              M('newnote')
            }}>New assessment</button>}</div>
          {recordList}</section>}
        {page === 'Pickup dispatch' && <Dispatch vis={vis} names={patients}/>}
        {page === 'Weekly availability' &&
            <section className="panel"><Week key={doctor} owner={doctor} schedule={weekly}
                                             onSave={v => setWeek(doctor, v)}/></section>}
        {page === 'Car schedule' && <section className="panel form"><label>Patrol car<select value={carOwner}
                                                                                             onChange={e => CO(e.target.value)}>
            <option>Car 12</option>
            <option>Car 14</option>
        </select></label><p>{carOwner === 'Car 12' ? 'East District' : 'North District'} coverage</p><Week
            key={carOwner} owner={carOwner} schedule={weekly} onSave={v => setWeek(carOwner, v)}/></section>}
        {page === 'Access log' && <section className="panel"><h2>Demo
            activity</h2>{[...logs, ...caseEvents].length ? [...logs, ...caseEvents].map((l, i) => <div
            className="timelineRow" key={i}>
            <strong>{l.user_id} · {l.actor} · {l.action}</strong><span>{l.record} · {l.at}</span></div>) :
          <p>No recorded activity yet.</p>}</section>}
        {(['My health', 'Clinical workspace', 'Operations'].includes(page) || (page === 'Medical records' && ['Doctor', 'Patient'].includes(role))) &&
            <Relations recordsOnly={page === 'Medical records'} key={role + doctor + pi} role={role} name={activePatient}
                       patientId={String(pi)} onAudit={audit}
                       doctorId={doctorId ? String(doctorId) : ''}/>}
        {((page === 'Care directory' && role === 'Manager') || (page === 'Care details' && role === 'Patient')) &&
            <CareLists key={role + pi} manager={role === 'Manager'} id={String(pi)} names={patients}/>}
        {page === 'Database' && role === 'Manager' && <Model/>}
        {page === 'My profile' && role === 'Patient' &&
            <Profile key={pi} patientId={String(pi)} onSave={(n, a) => {
              if (pi === 1) {
                A(n);
                B(a);
              }
              Z('Profile saved')
            }}/>}
        {page === 'Patient map' && role === 'Patient' && <PatientMap key={pi} patientId={String(pi)}/>}
        <footer><ShieldCheck size={14}/> Database-backed care workspace <i/> PostgreSQL</footer>
      </div>
    </main>
    {modal && <div className="overlay">
        <section className={modal === 'book' ? 'dialog booking' : 'dialog'} role="dialog" aria-modal="true"
                 aria-label="Care details">
            <button className="close" aria-label="Close dialog" onClick={() => M('')}><X size={19}/></button>
          {modal === 'book' ? <form className="form" onSubmit={e => {
            e.preventDefault();
            save()
          }}><h2>{edit ? 'Reschedule visit' : 'Book appointment'}</h2><label>Appointment type<select value={mode}
                                                                                                     onChange={e => {
                                                                                                       T(e.target.value);
                                                                                                       D('');
                                                                                                       H('')
                                                                                                     }}>
            <option>Clinic pickup</option>
            <option>Online consultation</option>
          </select></label>{role !== 'Patient' && <label>Patient<select value={patientFor} onChange={e => {
            PF(e.target.value);
            D('')
          }}>{patients.map(n => <option key={n}>{n}</option>)}</select></label>}<label>Doctor<select value={doc}
                                                                                                     onChange={e => {
                                                                                                       J(e.target.value);
                                                                                                       D('')
                                                                                                     }}>{doctors.map(d =>
            <option key={d}>{d}</option>)}</select></label><Week key={doc} owner={doc} schedule={weekly}
                                                                 allowed={available} selected={date + time}
                                                                 onPick={(d, t) => {
                                                                   D(d);
                                                                   H(t);
                                                                   F('')
                                                                 }}/>
            <p>{date ? date + ' · ' + time + ' · ' : ''}{candidateCar ? 'Car ' + candidateCar + ' · ' + district(candidateIndex) + ' to ' + clinic : 'Online consultation'}</p>{err &&
                  <p role="alert">{err}</p>}
            <button className="primary">Confirm appointment</button>
          </form> : modal === 'cancel' ? <><h2>Cancel this visit?</h2><p>The reserved time will become available
            again.</p>
            <button className="primary" onClick={async () => {
              try {
                const response = await fetch(`/api/appointments/${confirm}`, {method: 'DELETE'})
                const result = await response.json().catch(() => null)
                if (!response.ok) throw new Error(result?.error || 'Unable to cancel appointment')
                V(vis.filter(v => v.id !== confirm));
                M('');
                Z('Appointment cancelled')
              } catch (error) {
                F(error instanceof Error ? error.message : 'Unable to cancel appointment')
              }
            }}>Cancel appointment
            </button>
          </> : modal === 'detail' ? <><h2>Appointment details</h2>{ownVisits.filter(v => v.id === edit).map(v => <div
            key={v.id}>{visitCard(v)}
            <p>{v.car ? 'Pickup address: ' + addr + ' · Car ' + v.car : 'Online consultation'}</p>
          </div>)}</> : modal === 'newnote' ? <form className="form" onSubmit={e => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            N([{
              title: String(f.get('title')),
              doctor,
              patient: String(f.get('patient')) === name ? undefined : String(f.get('patient')),
              body: String(f.get('body')),
              day: today,
              secret: f.has('secret'),
              reason: String(f.get('reason') || ''),
              symptoms: String(f.get('symptoms'))
            }, ...notes]);
            audit(f.has('secret') ? 'Restricted assessment' : String(f.get('title')), 'changed');
            M('');
            Z('Assessment saved')
          }}><h2>New assessment</h2><label>Patient<select name="patient"
                                                          required>{Array.from(new Set(ownVisits.map(patientName))).map(n =>
            <option key={n}>{n}</option>)}</select></label><label>Symptoms<textarea name="symptoms"
                                                                                    required/></label><label>Record
            title<input name="title" required/></label><label>Diagnosis and treatment<textarea name="body"
                                                                                               required/></label><label><input
            type="checkbox" name="secret" checked={restrict} onChange={e => setRestrict(e.target.checked)}/> Restrict
            diagnosis to treating doctor</label>{restrict &&
              <label>Reason for restriction<textarea name="reason" required/></label>}
            <button className="primary">Save assessment</button>
          </form> : <><h2>{sel?.secret && role !== 'Doctor' ? 'Restricted assessment' : sel?.title}</h2>
            <p>{sel?.doctor} · {sel?.day}</p><p>{sel?.symptoms}</p>
            <p>{sel?.secret && role !== 'Doctor' ? 'Diagnosis restricted to treating doctor' : sel?.body}</p>{sel?.secret && role === 'Doctor' &&
                  <p>Reason for restriction
                      · {sel.reason || 'No reason recorded in this older note.'}</p>}{sel?.secret && role === 'Doctor' && sel.doctor === doctor &&
                  <form onSubmit={e => {
                    e.preventDefault();
                    const released = {...sel, secret: false, reason: undefined};
                    N(notes.map(n => n === sel ? released : n));
                    K(released);
                    audit('Restricted assessment', 'released to patient')
                  }}><label><input type="checkbox" required/> I have discussed this diagnosis with the patient.</label>
                      <button>Release diagnosis to patient</button>
                  </form>}</>}</section>
    </div>}{toast && <div role="status" className="toast"><Check size={16}/>{toast}</div>}</div>
}
