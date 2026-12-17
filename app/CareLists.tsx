'use client'
import { useEffect, useState } from 'react'
import schema from './model.json'

type Row = Record<string, string>
type Kind = 'Treatments' | 'Emergency locations' | 'User accounts'
type Settings = { username: string; salt?: string; verifier?: string }
const kinds: Kind[] = ['Treatments', 'Emergency locations', 'User accounts']
const accountKey = 'careway:accountSettings', locationKey = 'careway:emergencyLocations'

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}

async function loadTable(name: string): Promise<Row[]> {
  const res = await fetch((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/model/' + name + '.json');
  if (!res.ok) throw Error('Unable to load ' + name)
  const fields = schema.find(t => t.name === name)!.columns
  return (await res.json() as string[][]).map(values => Object.fromEntries(fields.map((key, i) => [key, values[i]])))
}

async function verifier(password: string, salt: string) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bytes = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    hash: 'SHA-256',
    salt: new TextEncoder().encode(salt),
    iterations: 210000
  }, material, 256)
  return Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2, '0')).join('')
}

export function CareLists({manager, id, names, initial = 'Treatments'}: {
  manager: boolean;
  id: string;
  names: string[];
  initial?: Kind
}) {
  const [kind, K] = useState<Kind>(initial), [db, B] = useState<Record<string, Row[]> | null>(null), [failure, F] = useState(''), [query, Q] = useState(''), [limit, L] = useState(20), [message, M] = useState(''), [editing, E] = useState(''), [lng, X] = useState(''), [lat, Y] = useState(''), [accounts, A] = useState<Record<string, Settings>>({}), [locations, G] = useState<Record<string, Row[]>>({}), [changes, C] = useState<{
    treatments: Row[],
    status: Record<string, string>
  }>({treatments: [], status: {}})
  useEffect(() => {
    let valid = true;
    Promise.all(['treatment', 'app_user', 'emergency_location'].map(async n => [n, await loadTable(n)] as const)).then(async v => {
      if (!valid) return
      const data = Object.fromEntries(v) as Record<string, Row[]>
      try {
        const [treatments, locations] = await Promise.all([
          fetch(`/api/patients/${id}/treatments`).then(r => r.ok ? r.json() : []).catch(() => []),
          fetch(`/api/patients/${id}/emergency-locations`).then(r => r.ok ? r.json() : []).catch(() => []),
        ])
        data.treatment = (treatments as Row[]).map(row => ({...row, patient_id: id}))
        data.emergency_location = (locations as Row[]).map(row => ({
          patient_id: id,
          location_no: String(row.location_no),
          location: `SRID=4326;POINT(${row.longitude} ${row.latitude})`,
        }))
      } catch {
        // Keep the bundled data available when the database API is unavailable.
      }
      B(data)
    }).catch(() => {
      if (valid) F('Could not load the project data. Please reopen this page.')
    });
    A(read(accountKey, {}));
    G(read(locationKey, {}));
    C(read('careway:relations', {treatments: [], status: {}}));
    return () => {
      valid = false
    }
  }, [])
  if (!db) return <p role="status">{failure || 'Loading care records…'}</p>
  const label = (i: string) => names[+i - 1] || ('Patient ' + i)
  const allAccounts = [...db.app_user];
  for (let i = 1; i <= 5; i++) if (!allAccounts.some(r => r.patient_id === String(i))) allAccounts.push({
    user_id: 'demo-p' + i,
    username: 'patient' + i + '@example.invalid',
    user_role: 'patient',
    patient_id: String(i),
    doctor_id: '',
    is_active: 't'
  })
  const account = allAccounts.find(r => r.patient_id === id && r.user_role === 'patient')!,
    setting = accounts[account?.user_id]
  const own = locations[id] ?? db.emergency_location.filter(r => r.patient_id === id)
  const allLocations = [...db.emergency_location.filter(r => !(r.patient_id in locations)), ...Object.values(locations).flat()]

  async function persistLocations(rows: Row[]) {
    const next = {...locations, [id]: rows};
    localStorage.setItem(locationKey, JSON.stringify(next));
    G(next)
    await Promise.all(rows.map(async row => {
      const point = String(row.location).match(/POINT\s*\(\s*([^\s]+)\s+([^)]+)/i)
      if (!point) return
      await fetch(`/api/patients/${id}/emergency-locations`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          location_no: Number(row.location_no),
          longitude: Number(point[1]),
          latitude: Number(point[2]),
        }),
      })
    }))
  }

  const records = kind === 'Treatments' ? [...db.treatment, ...(changes.treatments || [])].map(r => ({
    patient_id: r.patient_id,
    Patient: label(r.patient_id),
    Treatment: r.treatment_name,
    Status: (changes.status?.[r.treatment_id] ?? r.is_ongoing) === 't' ? 'Ongoing' : 'Completed'
  })) : kind === 'Emergency locations' ? allLocations.map(r => ({
    patient_id: r.patient_id,
    Patient: label(r.patient_id),
    Number: r.location_no,
    Location: r.location
  })) : allAccounts.map(r => ({
    patient_id: r.patient_id,
    'User ID': r.user_id,
    Username: accounts[r.user_id]?.username || r.username,
    Role: r.user_role,
    Status: r.is_active === 't' ? 'Active' : 'Inactive',
    Linked: r.patient_id ? label(r.patient_id) : r.doctor_id ? 'Doctor ' + r.doctor_id : '—'
  }))
  const rows = (records as Row[]).filter(r => (manager || r.patient_id === id) && Object.values(r).join(' ').toLowerCase().includes(query.toLowerCase()))
  const cols = kind === 'Treatments' ? ['Patient', 'Treatment', 'Status'] : kind === 'Emergency locations' ? ['Patient', 'Number', 'Location'] : ['User ID', 'Username', 'Role', 'Status', 'Linked']
  return <div className="rel">
    <div className="tabs">{kinds.map(k => <button key={k} className={kind === k ? 'chosen' : ''} onClick={() => {
      K(k);
      Q('');
      L(20);
      M('');
      E('')
    }}>{!manager && k === 'User accounts' ? 'My account' : k}</button>)}</div>
    <section className="panel model form">
      <h2>{!manager && kind === 'User accounts' ? 'My account' : kind}</h2>{manager &&
        <label>Search by name, ID, role or status<input value={query} onChange={e => {
          Q(e.target.value);
          L(20)
        }}/></label>}<small>{rows.length} entries</small>
      <div className="gridScroll">
        <table>
          <thead>
          <tr>{cols.map(k => <th key={k}>{k}</th>)}{!manager && kind === 'Emergency locations' && <th>Actions</th>}</tr>
          </thead>
          <tbody>{rows.slice(0, limit).map((r, i) => <tr key={i}>{cols.map(k => <td
            key={k}>{r[k]}</td>)}{!manager && kind === 'Emergency locations' && <td>
              <button onClick={() => {
                const p = r.Location.match(/POINT\s*\(\s*([\d.+-]+)\s+([\d.+-]+)/i);
                X(p?.[1] || '');
                Y(p?.[2] || '');
                E(r.Number);
                M('')
              }}>Edit
              </button>
              <button onClick={async () => {
                await fetch(`/api/patients/${id}/emergency-locations/${encodeURIComponent(r.Number)}`, {method: 'DELETE'})
                persistLocations(own.filter(l => l.location_no !== r.Number));
                E('');
                M('Location removed')
              }}>Remove
              </button>
          </td>}</tr>)}</tbody>
        </table>
      </div>
      {!rows.length && <p>No matching entries.</p>}{rows.length > limit &&
        <button onClick={() => L(limit + 50)}>Show more</button>}</section>
    {!manager && kind === 'Emergency locations' && <form className="panel form" onSubmit={e => {
      e.preventDefault();
      const no = editing || String(Math.max(0, ...own.map(r => +r.location_no)) + 1);
      persistLocations([...own.filter(r => r.location_no !== no), {
        patient_id: id,
        location_no: no,
        location: 'SRID=4326;POINT(' + Number(lng) + ' ' + Number(lat) + ')'
      }]);
      X('');
      Y('');
      E('');
      M('Emergency location saved')
    }}><h2>{editing ? 'Edit location ' + editing : 'Add emergency location'}</h2><p>Save a point where the care team can
        find you in an emergency. Your regular pickup address is managed in My profile.</p>
        <div className="profileGrid"><label>Longitude<input type="number" step="any" min="-180" max="180" value={lng}
                                                            onChange={e => X(e.target.value)} required/></label><label>Latitude<input
            type="number" step="any" min="-90" max="90" value={lat} onChange={e => Y(e.target.value)} required/></label>
        </div>
        <button className="primary">Save location</button>
    </form>}
    {!manager && kind === 'User accounts' && account &&
        <form key={account.user_id} className="panel form" onSubmit={async e => {
          e.preventDefault();
          const form = e.currentTarget, f = new FormData(form),
            username = String(f.get('username')).trim().toLowerCase(), password = String(f.get('new') || '');
          if (allAccounts.some(r => r.user_id !== account.user_id && (accounts[r.user_id]?.username || r.username).toLowerCase() === username)) {
            M('That username is already in use.');
            return
          }
          if (setting?.verifier && await verifier(String(f.get('current')), setting.salt!) !== setting.verifier) {
            M('Current demo password is incorrect.');
            return
          }
          let next: Settings = {...setting, username};
          if (password) {
            if (password !== f.get('confirm')) {
              M('The new passwords must match.');
              return
            }
            const salt = crypto.randomUUID();
            next = {username, salt, verifier: await verifier(password, salt)}
          }
          const updated = {...accounts, [account.user_id]: next};
          localStorage.setItem(accountKey, JSON.stringify(updated));
          A(updated);
          form.reset();
          M('Account settings saved')
        }}><h2>Account settings</h2><p>Use a demo password. It protects changes to these browser-local account settings.
            The workspace selector remains available for the class demonstration.</p><label>Username (email)<input
            type="email" name="username" defaultValue={setting?.username || account.username}
            required/></label>{setting?.verifier &&
            <label>Current demo password<input type="password" name="current" autoComplete="current-password" required/></label>}<label>{setting?.verifier ? 'New demo password (optional)' : 'Set a demo password'}<input
            type="password" name="new" minLength={8} autoComplete="new-password"/></label><label>Confirm new
            password<input type="password" name="confirm" autoComplete="new-password"/></label>
            <button className="primary">Save account settings</button>
        </form>}
    {message && <p role="status">{message}</p>}</div>
}
