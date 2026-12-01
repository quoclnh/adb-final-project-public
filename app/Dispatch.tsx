'use client'
import { useState } from 'react'
import { areas, district, iso } from './Week'

type Stop = { day: string; time: string; patient?: string; car: number | null }
const points = [[1, 1], [3, 2], [2, 4], [6, 2], [5, 4]]

// Manhattan distances are shortest-path lengths on this synthetic rectangular street grid.
function distance(a: number[], b: number[]) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])
}

function best(ids: number[], start: number[]) {
  let bestCost = Infinity, order: number[] = [];

  function search(path: number[], left: number[], p: number[], cost: number) {
    if (!left.length) {
      const total = cost + distance(p, [4, 3]);
      if (total < bestCost) {
        bestCost = total;
        order = path
      }
      return
    }
    for (const id of left) search([...path, id], left.filter(x => x !== id), points[id], cost + distance(p, points[id]))
  }

  search([], ids, start, 0);
  return {order, bestCost}
}

export function Dispatch({vis, names}: { vis: Stop[], names: string[] }) {
  const [date, D] = useState(vis.find(v => v.car && v.day >= iso(new Date()))?.day || iso(new Date())), [area, A] = useState(areas[0])
  const car = area === areas[0] ? 12 : 14
  const selected = vis.filter(v => v.car === car && v.day === date).map(v => ({
    i: names.indexOf(v.patient || names[0]),
    time: v.time
  })).filter(v => v.i >= 0 && district(v.i) === area)
  const ids = [...new Set(selected.map(v => v.i))], plan = best(ids, area === areas[0] ? [0, 0] : [7, 0])
  return <div className="panel form"><h2>Daily pickup planner</h2>
    <div className="profileGrid"><label>Appointment day<input type="date" value={date}
                                                              onChange={e => D(e.target.value)}/></label><label>Service
      area<select value={area} onChange={e => A(e.target.value)}>{areas.map(a => <option key={a}>{a}</option>)}</select></label>
    </div>
    {ids.length ? <><strong>Car {car} · {plan.bestCost} demo road blocks</strong>
      <ol>{plan.order.map(i => <li key={i}>{names[i]} · clinic
        appointment {selected.filter(v => v.i === i).map(v => v.time).join(', ')}</li>)}
        <li>Hsinchu Community Clinic</li>
      </ol>
    </> : <p>No assigned pickups for this day and area.</p>}<small>Shortest distance on a synthetic street grid. This
      preview groups distinct pickup points and does not verify shared-ride capacity or arrival deadlines.</small></div>
}
