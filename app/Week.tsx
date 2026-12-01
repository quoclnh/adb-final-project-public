'use client'
import { useState } from 'react'

export const roster = ['Dr. Lin Wei', 'Dr. Chen Yu', 'Dr. Wu An', 'Dr. Hsu Wen', 'Dr. Kao Li']
export const people = ['Maya Lin', 'Kai Huang', 'Mei Wu', 'An Chen', 'Yu Kao']
export const areas = ['East District', 'North District']
export const district = (i: number) => areas[i < 3 ? 0 : 1]
export const carFor = (i: number) => i < 3 ? 12 : 14
export type Schedule = Record<string, string[]>
export const iso = (d: Date) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
export const hour = (h: number) => String(h).padStart(2, '0') + ':00'
const hours = Array.from({length: 9}, (_, i) => i + 9), days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function slot(d: string, t: string) {
  return ((new Date(d + 'T12:00').getDay() + 6) % 7) + '/' + t
}

export function defaults(): Schedule {
  const s: Schedule = {};
  roster.forEach((n, i) => {
    s[n] = [0, 1, 2, 3, 4].flatMap(k => [9 + (k + i) % 3, 14 + (k + i) % 3].map(h => k + '/' + hour(h)))
  });
  for (const n of ['Car 12', 'Car 14']) s[n] = Array.from({length: 6}, (_, i) => hours.map(h => i + '/' + hour(h))).flat();
  return s
}

export function Week({owner, schedule, onSave, onPick, allowed, selected}: {
  owner: string;
  schedule: Schedule;
  onSave?: (v: string[]) => void;
  onPick?: (d: string, t: string) => void;
  allowed?: (d: string, t: string) => boolean;
  selected?: string
}) {
  const [offset, O] = useState(0), [draft, D] = useState(schedule[owner] || []), [msg, M] = useState('')
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7 + offset * 7)
  const dates = days.map((_, i) => {
    let x = new Date(start);
    x.setDate(x.getDate() + i);
    return iso(x)
  })
  const editing = !!onSave, slots = editing ? draft : schedule[owner] || []
  return <div className="week">
    <div className="panelTitle"><h2>{editing ? 'Set weekly availability' : 'Choose an available visit'}</h2></div>
    <p>{owner} · {editing ? 'Saved hours repeat each week.' : 'Select a green time to book.'}</p>
    <div className="weekNav"><strong>Week of {dates[0]}</strong>
      <button type="button" onClick={() => O(offset - 1)}>Previous</button>
      <button type="button" onClick={() => O(0)}>Today</button>
      <button type="button" onClick={() => O(offset + 1)}>Next</button>
    </div>
    <div className="gridScroll">
      <table>
        <thead>
        <tr>
          <th>Time</th>
          {days.map((d, i) => <th key={d}>{d}<small>{dates[i].slice(5)}</small></th>)}</tr>
        </thead>
        <tbody>{hours.map(h => <tr key={h}>
          <th>{hour(h)}</th>
          {dates.map((d, i) => {
            const k = i + '/' + hour(h), open = slots.includes(k) && (editing || !!allowed?.(d, hour(h))),
              chosen = !editing && selected === d + hour(h);
            return <td key={d}>
              <button type="button" aria-label={d + ' ' + hour(h)} aria-pressed={editing ? open : chosen}
                      disabled={!editing && !open} className={chosen ? 'selected' : open ? 'available' : ''}
                      onClick={() => {
                        if (editing) {
                          D(open ? draft.filter(s => s !== k) : [...draft, k]);
                          M('')
                        } else onPick?.(d, hour(h))
                      }}>{chosen ? '✓' : open ? '●' : '–'}</button>
            </td>
          })}</tr>)}</tbody>
      </table>
    </div>
    {editing && <div className="weekNav"><span>{draft.length} weekly slots</span>
        <button type="button" className="primary" onClick={() => {
          onSave?.(draft);
          M('Weekly schedule saved')
        }}>Save availability
        </button>
        <span role="status">{msg}</span></div>}</div>
}
