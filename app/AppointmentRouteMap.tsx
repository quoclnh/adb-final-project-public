'use client'
import { useEffect, useRef, useState } from 'react'

type Point = { role: 'car' | 'patient' | 'clinic'; id: number; name: string; lat: number; lng: number }
type Leg = { from: string; to: string; geojson: GeoJSON.LineString; meters: number; minutes: number; road: boolean }

const LEG_COLOR: Record<string, string> = { car: '#2563eb', patient: '#16a34a' }
const ICON: Record<string, string> = { car: '🚑', patient: '🧑', clinic: '🏥' }

// Small map under an appointment row: patrol car -> patient -> clinic, on real roads.
export function AppointmentRouteMap({ appointmentId }: { appointmentId: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<{ points: Point[]; legs: Leg[] } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    fetch(`/api/appointments/${appointmentId}/map`, { cache: 'no-store' })
      .then(r => r.json())
      .then(d => { if (!alive) return; if (d.error) setError(d.error); else setData(d) })
      .catch(() => { if (alive) setError('Unable to load the route map.') })
    return () => { alive = false }
  }, [appointmentId])

  useEffect(() => {
    if (!data || !box.current) return
    let map: import('leaflet').Map | null = null
    let gone = false
    import('leaflet').then(L => {
      if (gone || !box.current) return
      map = L.map(box.current, { scrollWheelZoom: false })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors', maxZoom: 19,
      }).addTo(map)
      const group = L.featureGroup().addTo(map)
      for (const leg of data.legs) {
        L.geoJSON(leg.geojson, { style: { color: LEG_COLOR[leg.from] ?? '#2563eb', weight: 5, opacity: 0.85,
          dashArray: leg.road ? undefined : '6 6' } })
          .bindTooltip(`${(leg.meters / 1000).toFixed(1)} km · about ${leg.minutes} min`).addTo(group)
      }
      for (const p of data.points) {
        L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '',
          html: `<div style="font-size:20px;line-height:20px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.4))">${ICON[p.role]}</div>`,
          iconSize: [22, 22], iconAnchor: [11, 11] }) })
          .bindTooltip(p.name).addTo(group)
      }
      if (group.getLayers().length) map.fitBounds(group.getBounds(), { padding: [24, 24], maxZoom: 16 })
    })
    return () => { gone = true; map?.remove() }
  }, [data])

  const total = data?.legs.reduce((a, l) => ({ m: a.m + l.meters, min: a.min + l.minutes }), { m: 0, min: 0 })
  const leg = (from: string) => data?.legs.find(l => l.from === from)

  return (
    <div style={{ gridColumn: '1 / -1', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', background: '#fff' }}>
      {error && <p role="alert" style={{ margin: 12 }}>{error}</p>}
      {!data && !error && <p role="status" style={{ margin: 12 }}>Loading route…</p>}
      {data && <>
        <div ref={box} style={{ height: 260, width: '100%' }} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, padding: '8px 12px', fontSize: 13, color: '#475569' }}>
          {leg('car') && <span><b style={{ color: LEG_COLOR.car }}>━</b> 🚑 Car to patient: {(leg('car')!.meters / 1000).toFixed(1)} km, about {leg('car')!.minutes} min</span>}
          {leg('patient') && <span><b style={{ color: LEG_COLOR.patient }}>━</b> 🧑 Patient to 🏥 clinic: {(leg('patient')!.meters / 1000).toFixed(1)} km, about {leg('patient')!.minutes} min</span>}
          {total && <span><b>Total:</b> {(total.m / 1000).toFixed(1)} km, about {total.min} min</span>}
          {data.legs.some(l => !l.road) && <span>(dashed line: no road path found, straight line shown)</span>}
        </div>
      </>}
    </div>
  )
}
