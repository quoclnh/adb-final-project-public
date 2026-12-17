'use client'
import { useEffect, useState } from 'react'
import EncounterRecords from './EncounterRecords'
import schema from './model.json'

type Row = Record<string, string>
type Data = Record<string, Row[]>
type Changes = { conditions: Row[], treatments: Row[], status: Record<string, string>, cars: Record<string, string> }
const empty: Changes = {conditions: [], treatments: [], status: {}, cars: {}}
const labels: Record<string, string> = {
  full_name: 'Name',
  is_ongoing: 'Status',
  diagnosis_datetime: 'Assessment time',
  doctor_name: 'Doctor',
  place: 'Clinic',
  car: 'Transport',
  evidence_no: 'File number',
  file_size: 'Bytes',
  travel_time: 'Travel time',
  is_available: 'Available',
  disease_name: 'Condition'
}

function List({title, rows, fields}: { title: string; rows: Row[]; fields: string[] }) {
  const [limit, L] = useState(8);
  return <section className="panel relPanel">
    <div className="panelTitle"><h2>{title}</h2><small>{rows.length}</small></div>
    {rows.length ? <>
        <div className="gridScroll">
          <table>
            <thead>
            <tr>{fields.map(k => <th key={k}>{labels[k] || k.replaceAll('_', ' ')}</th>)}</tr>
            </thead>
            <tbody>{rows.slice(0, limit).map((r, i) => <tr key={i}>{fields.map(k => <td
              key={k}>{r[k] || '—'}</td>)}</tr>)}</tbody>
          </table>
        </div>
        {rows.length > limit && <button className="more" onClick={() => L(limit + 12)}>Show more</button>}</> :
      <p>No linked entries.</p>}</section>
}

const common = ['patient', 'doctor', 'clinic', 'appointment', 'medical_record', 'diagnosed_with', 'disease', 'treatment', 'app_user', 'consent', 'evidence']
const adminTables = ['patrol_car', 'crew_member', 'equipment', 'equipped_with', 'operating_schedule', 'covers', 'route', 'traffic_condition', 'appointment', 'patient', 'doctor']
export default function Relations({role, doctorId, name, patientId = '1', recordsOnly = false, onAudit}: {
  recordsOnly?: boolean;
  role: string;
  doctorId: string;
  name: string;
  patientId?: string;
  onAudit?: (record: string, action: string) => void
}) {
  const [db, B] = useState<Data>({}), [load, M] = useState('Loading linked records…'), [pick, P] = useState(''), [tab, T] = useState(''), [edits, E] = useState<Changes>(empty), [choice, C] = useState(''), [therapy, H] = useState('')
  useEffect(() => {
    const abort = new AbortController();
    const tables = role === 'Admin' ? adminTables : [...common, ...(role === 'Doctor' ? ['practices_in', 'doctor_availability', 'access_log'] : ['route', 'emergency_location'])];
    const patientView = role === "Patient";
    const clinical = ["medical_record", "evidence", "consent"];
    Promise.all(tables.filter(n => !patientView || !clinical.includes(n)).map(async n => {
      const res = await fetch((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/model/' + n + '.json', {signal: abort.signal});
      if (!res.ok) throw Error();
      const rows: string[][] = await res.json();
      const cols = schema.find(x => x.name === n)!.columns;
      return [n, rows.map(row => Object.fromEntries(cols.map((c, i) => [c, row[i]])))]
    })).then(async result => {
      const data: Data = Object.fromEntries(result)
      try {
        if (role === 'Patient') {
          const [conditions, treatments, locations, appointments, records] = await Promise.all([
            fetch(`/api/patients/${patientId}/conditions`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
            fetch(`/api/patients/${patientId}/treatments`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
            fetch(`/api/patients/${patientId}/emergency-locations`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
            fetch(`/api/patients/${patientId}/appointments`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
            fetch(`/api/patients/${patientId}/medical-records`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
          ])
          data.diagnosed_with = (conditions as Row[]).map(row => ({
            patient_id: patientId,
            disease_id: String(row.disease_id),
          }))
          data.disease = (conditions as Row[]).map(row => ({
            disease_id: String(row.disease_id),
            disease_name: String(row.disease_name),
          }))
          data.treatment = (treatments as Row[]).map(row => ({...row, patient_id: patientId}))
          data.emergency_location = (locations as Row[]).map(row => ({
            patient_id: patientId,
            location_no: String(row.location_no),
            location: `SRID=4326;POINT(${row.longitude} ${row.latitude})`,
          }))
          data.appointment = (appointments as Row[]).map(row => ({...row, patient_id: patientId}))
          data.medical_record = (records as Row[]).map(row => ({...row, patient_id: patientId}))
        }
        if (role === 'Doctor') {
          const patientsResult = await fetch(`/api/doctors/${doctorId}/patients`, {signal: abort.signal})
          const doctorPatients = patientsResult.ok ? await patientsResult.json() as Row[] : []
          const appointmentResponse = await fetch(`/api/doctors/${doctorId}/appointments?start=2020-01-01T00:00:00&end=2030-12-31T23:59:59`, {signal: abort.signal})
          data.appointment = appointmentResponse.ok ? await appointmentResponse.json() as Row[] : []
          data.medical_record = []
          data.evidence = []
          data.consent = []
          for (const patient of doctorPatients) {
            const pid = String(patient.patient_id)
            const [conditions, treatments, records] = await Promise.all([
              fetch(`/api/patients/${pid}/conditions`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
              fetch(`/api/patients/${pid}/treatments`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
              fetch(`/api/patients/${pid}/medical-records`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
            ])
            data.diagnosed_with = [...(data.diagnosed_with || []), ...(conditions as Row[]).map(row => ({patient_id: pid, disease_id: String(row.disease_id)}))]
            data.disease = [...(data.disease || []), ...(conditions as Row[]).map(row => ({disease_id: String(row.disease_id), disease_name: String(row.disease_name)}))]
            data.treatment = [...(data.treatment || []), ...(treatments as Row[]).map(row => ({...row, patient_id: pid}))]
            data.medical_record = [...(data.medical_record || []), ...(records as Row[]).map(row => ({...row, patient_id: pid, doctor_id: doctorId}))]
          }
        }
        if (role === 'Admin') {
          const [cars, appointments, traffic] = await Promise.all([
            Promise.all(['12', '14'].map(id => fetch(`/api/patrol-cars?patrolCarId=${id}`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []))),
            fetch('/api/appointments', {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
            fetch('/api/traffic-conditions', {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
          ])
          data.patrol_car = (cars.flat() as Row[])
          data.appointment = (appointments as Row[])
          data.traffic_condition = (traffic as Row[])
          for (const patrolCarId of ['12', '14']) {
            const [crew, equipment, schedule, coverage] = await Promise.all([
              fetch(`/api/patrol-cars/${patrolCarId}/crew`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
              fetch(`/api/patrol-cars/${patrolCarId}/equipment`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
              fetch(`/api/patrol-cars/${patrolCarId}/schedule`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
              fetch(`/api/patrol-cars/${patrolCarId}/coverage`, {signal: abort.signal}).then(r => r.ok ? r.json() : []).catch(() => []),
            ])
            data.crew_member = [...(data.crew_member || []), ...(crew as Row[])]
            data.equipped_with = [...(data.equipped_with || []), ...(equipment as Row[])]
            data.operating_schedule = [...(data.operating_schedule || []), ...(schedule as Row[])]
            data.covers = [...(data.covers || []), ...(coverage as Row[])]
          }
        }
      } catch (error) {
        if (error instanceof Error && error.name !== 'AbortError') console.warn('Could not load relational API data', error)
      }
      if (patientView) {
        const released: Record<string, {
          restricted: boolean
        }> = JSON.parse(localStorage.getItem('careway:record-visibility') || '{}')
        const parts = await Promise.all(['visits', ...Object.keys(released).filter(id => /^\d+$/.test(id) && released[id].restricted === false)].map(async key => {
          const response = await fetch((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/patient-records/' + patientId + '/' + key + '.json', {signal: abort.signal})
          if (!response.ok && key !== 'visits') return {}
          if (!response.ok) throw Error()
          return await response.json() as Data
        }))
        for (const n of clinical) data[n] = parts.flatMap(part => part[n] || [])
      }
      B(data);
      M('')
    }).catch(() => {
      if (!abort.signal.aborted) M('Could not load the sample records. Reopen this page to retry.')
    });
    try {
      E(JSON.parse(localStorage.getItem('careway:relations') || 'null') || empty)
    } catch {
    }
    return () => abort.abort()
  }, [role, patientId])

  function save(change: Changes) {
    localStorage.setItem('careway:relations', JSON.stringify(change));
    E(change)
  }

  if (load) return <p role="status">{load}</p>
  const all = (n: string) => db[n] || [], by = (n: string, k: string, id: string) => all(n).filter(r => r[k] === id),
    one = (n: string, k: string, id: string) => by(n, k, id)[0] || {},
    list = (title: string, rows: Row[], fields: string) => <List key={title} title={title} rows={rows}
                                                                 fields={fields.split(' ')}/>
  const nav = (items: string[]) => <div className="tabs relTabs">{items.map(x => <button key={x}
                                                                                         className={(tab || items[0]) === x ? 'chosen' : ''}
                                                                                         onClick={() => {
                                                                                           T(x);
                                                                                           if (x === 'Encounters') {
                                                                                             const id = role === 'Doctor' ? (ids.includes(pick) ? pick : ids[0]) : patientId;
                                                                                             by('medical_record', 'patient_id', id).filter(r => role !== 'Doctor' || r.doctor_id === doctorId).forEach(r => onAudit?.('Medical record ' + r.medical_record_id, 'viewed'))
                                                                                           }
                                                                                         }}>{x}</button>)}</div>
  const dateSort = (rows: Row[], k: string) => [...rows].sort((a, b) => b[k].localeCompare(a[k]))
  const patientLabel = (id: string) => ([name, 'Kai Huang', 'Mei Wu', 'An Chen', 'Yu Kao'][+id - 1] || 'Patient ' + id)
  const doctorLabel = (id: string) => id === '48' ? 'Dr. Lin Wei' : id === '97' ? 'Dr. Chen Yu' : ({
    '3': 'Dr. Wu An',
    '4': 'Dr. Hsu Wen',
    '5': 'Dr. Kao Li'
  } as Record<string, string>)[id] || 'Doctor ' + id
  const visits = (rows: Row[]) => dateSort(rows, 'scheduled_start').map(r => ({
    ...r,
    patient: patientLabel(r.patient_id),
    doctor_name: doctorLabel(r.doctor_id),
    place: one('clinic', 'clinic_id', one('doctor', 'doctor_id', r.doctor_id).clinic_id).clinic_address,
    car: r.patrol_car_id ? 'Car ' + r.patrol_car_id : 'Online'
  }))
  if (role === 'Admin') {
    const car = pick || '12', avail = edits.cars[car] ?? one('patrol_car', 'patrol_car_id', car).is_available;
    const linked = (n: string) => by(n, 'patrol_car_id', car);
    return <div className="rel">
      <div className="panel form"><label>Patrol car<select value={car}
                                                           onChange={e => P(e.target.value)}>{all('patrol_car').map(r =>
        <option key={r.patrol_car_id} value={r.patrol_car_id}>Car {r.patrol_car_id}</option>)}</select></label><label>Dispatch
        availability<select value={avail}
                            onChange={async e => {
                              save({...edits, cars: {...edits.cars, [car]: e.target.value}})
                              await fetch(`/api/patrol-cars/${car}/status`, {
                                method: 'PATCH',
                                headers: {'Content-Type': 'application/json'},
                                body: JSON.stringify({is_available: e.target.value === 't'}),
                              })
                            }}>
          <option value="t">Available</option>
          <option value="f">Unavailable</option>
        </select></label></div>
      {nav(['Fleet', 'Coverage', 'Transport', 'Traffic'])}{(!tab || tab === 'Fleet') && <>{list('Crew', linked('crew_member'), 'full_name is_available')}{list('Onboard equipment', linked('equipped_with').map(r => ({...one('equipment', 'equipment_id', r.equipment_id), ...r})), 'equipment_name equipment_type is_available')}</>}{tab === 'Coverage' && <>{list('Operating schedule', linked('operating_schedule'), 'operation_day hours_available')}{list('Area coverage', linked('covers'), 'area_id operation_day start_hour end_hour')}</>}{tab === 'Transport' && <>{list('Allocated pickups', visits(linked('appointment')), 'patient doctor_name scheduled_start priority')}{list('Route stops', linked('route').map(r => ({
      ...r,
      patient: patientLabel(r.patient_id)
    })), 'calculated_at visit_order patient distance travel_time')}</>}{tab === 'Traffic' && <><p>Road sections follow
        the affected street in order. Each point is written as longitude and latitude (SRID
        4326).</p>{list('Traffic conditions', all('traffic_condition').map(r => ({
      ...r,
      travel_time: r.travel_time || 'Closed',
      end_time: r.end_time || 'Active'
    })), 'condition_id condition_type road_section travel_time start_time end_time')}</>}</div>
  }
  const doc = role === 'Doctor', mine = (n: string) => by(n, 'doctor_id', doctorId)
  const ids = Array.from(new Set([...mine('appointment'), ...mine('medical_record')].map(r => r.patient_id))).sort((a, b) => +a - +b)
  const pid = doc ? (ids.includes(pick) ? pick : ids[0] || '') : patientId
  const active = recordsOnly ? 'Encounters' : tab || (doc ? 'Caseload' : 'Conditions'),
    conditions = [...by('diagnosed_with', 'patient_id', pid), ...edits.conditions.filter(r => r.patient_id === pid)].map(r => one('disease', 'disease_id', r.disease_id))
  const treatments: Row[] = [...by('treatment', 'patient_id', pid), ...edits.treatments.filter(r => r.patient_id === pid)].map(r => ({
    ...r,
    status: (edits.status[r.treatment_id] ?? r.is_ongoing) === 't' ? 'Ongoing' : 'Completed'
  }))
  const records = dateSort(by('medical_record', 'patient_id', pid).filter(r => !doc || r.doctor_id === doctorId), 'diagnosis_datetime'),
    recordIds = new Set(records.map(r => r.medical_record_id)),
    released = new Set(records.filter(r => doc || r.is_diagnosis_secret !== 't').map(r => r.medical_record_id))
  const care = <>{list('Diagnosed conditions', conditions, 'disease_name')}{doc && pid &&
      <form className="panel inline" onSubmit={async e => {
        e.preventDefault();
        if (choice && !conditions.some(r => r.disease_id === choice)) {
          await fetch(`/api/patients/${pid}/conditions`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({disease_id: Number(choice)}),
          })
          save({...edits, conditions: [...edits.conditions, {patient_id: pid, disease_id: choice}]});
          C('')
        }
      }}><label>Condition from catalog<select value={choice} onChange={e => C(e.target.value)} required>
          <option value="">Select a disease</option>
        {all('disease').filter(r => !conditions.some(c => c.disease_id === r.disease_id)).map(r => <option
          key={r.disease_id} value={r.disease_id}>{r.disease_name}</option>)}</select></label>
          <button className="primary">Add condition</button>
      </form>}{list('Treatments', treatments, 'treatment_name status')}{doc && pid && <div className="panel form">
      <form className="inline" onSubmit={async e => {
        e.preventDefault();
        if (!therapy.trim()) return;
        const response = await fetch(`/api/patients/${pid}/treatments`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({treatment_name: therapy.trim(), is_ongoing: true}),
        })
        const result = await response.json().catch(() => null)
        if (response.ok) {
          save({
            ...edits,
            treatments: [...edits.treatments, {
              patient_id: pid,
              treatment_id: String(result?.treatment_id || Date.now()),
              treatment_name: therapy.trim(),
              is_ongoing: 't'
            }]
          });
        }
        H('')
      }}><label>Treatment name<input value={therapy} onChange={e => H(e.target.value)} required
                                     maxLength={255}/></label>
          <button className="primary">Add treatment</button>
      </form>
    {treatments.map(r => <label key={r.treatment_id}>{r.treatment_name}<select value={r.status} onChange={async e => {
      const ongoing = e.target.value === 'Ongoing'
      if (/^\d+$/.test(r.treatment_id)) {
        await fetch(`/api/treatments/${r.treatment_id}`, {
          method: 'PATCH',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({treatment_name: r.treatment_name, is_ongoing: ongoing}),
        })
      }
      save({
        ...edits,
        status: {...edits.status, [r.treatment_id]: ongoing ? 't' : 'f'}
      })
    }}>
      <option>Ongoing</option>
      <option>Completed</option>
    </select></label>)}</div>}</>
  return <div
    className="rel">{!recordsOnly && nav(doc ? ['Caseload', 'Encounters', 'Practice'] : ['Conditions', 'Encounters', 'Pickup and account'])}{doc && active !== 'Practice' &&
      <div className="panel form"><label>Assigned patient<select value={pid} onChange={e => {
        P(e.target.value);
        C('');
        H('')
      }}>{ids.map(id => <option key={id} value={id}>{patientLabel(id)} · #{id}</option>)}</select></label>
      </div>}{['Conditions', 'Caseload'].includes(active) && care}{active === 'Encounters' && <>{list('Appointments', visits(by('appointment', 'patient_id', pid).filter(r => !doc || r.doctor_id === doctorId)), 'scheduled_start doctor_name place car')}<EncounterRecords
      key={pid} records={records} evidence={all('evidence')} consents={all('consent')} doctor={doc}
      patient={patientLabel(pid)}
      doctorName={doctorLabel}/>{doc && list('Record access history', all('access_log').filter(r => recordIds.has(r.medical_record_id)), 'medical_record_id evidence_no user_id access_type accessed_at')}</>}{active === 'Pickup and account' && <>{list('Emergency locations', (JSON.parse(localStorage.getItem('careway:emergencyLocations') || '{}')[pid] || by('emergency_location', 'patient_id', pid)), 'location_no location')}{list('Pickup route stops', by('route', 'patient_id', pid), 'patrol_car_id calculated_at visit_order distance travel_time')}{list('Linked account', by('app_user', 'patient_id', pid).map(r => ({
    ...r,
    username: JSON.parse(localStorage.getItem('careway:accountSettings') || '{}')[r.user_id]?.username || r.username
  })), 'username user_role is_active')}</>}{active === 'Practice' && <>{list('My practice', mine('doctor').map(r => ({
    ...r,
    doctor_name: doctorLabel(doctorId),
    place: one('clinic', 'clinic_id', r.clinic_id).clinic_address
  })), 'doctor_name specialty license_number place')}{list('Practice areas', mine('practices_in'), 'area_id')}{list('Availability', mine('doctor_availability'), 'available_day start_hour end_hour availability_type')}{list('Linked account', mine('app_user'), 'username user_role is_active')}</>}</div>
}
