'use client'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type * as Leaflet from 'leaflet'

type Car = { id: number; lat: number; lng: number; state: string; to: string | null }
type Stop = { car: number; no: number; kind: string; patient: number | null; appointment: number | null; lat: number; lng: number; arrive: string; done: boolean; priority: number | null }
type Route = { car: number; leg: number; version: number; active: boolean; geojson: GeoJSON.LineString }
type Traffic = { id: number; type: string; until: string | null; geojson: GeoJSON.Geometry }
type Ev = { id: number; at: string; kind: string; title: string; detail: string; car: number | null; lat: number | null; lng: number | null }
type State = { now: string; running: boolean; cars: Car[]; stops: Stop[]; routes: Route[]; traffic: Traffic[]; events: Ev[] }

const COLORS = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#4d7c0f', '#be185d', '#1d4ed8']
const TRAFFIC_COLOR: Record<string, string> = { 'heavy traffic': '#f97316', accident: '#dc2626', roadblock: '#111827' }

export default function LiveMap() {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<Leaflet.Map | null>(null)
  const L = useRef<typeof Leaflet | null>(null)
  const layers = useRef<{ routes?: Leaflet.LayerGroup; stops?: Leaflet.LayerGroup; traffic?: Leaflet.LayerGroup; cars: Map<number, Leaflet.Marker> }>({ cars: new Map() })
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState('')
  const [seen, setSeen] = useState<number>(0)

  // the map, once
  useEffect(() => {
    let gone = false
    import('leaflet').then(mod => {
      if (gone || !box.current || map.current) return
      L.current = mod
      const m = mod.map(box.current).setView([25.04, 121.55], 13)
      mod.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors', maxZoom: 19 }).addTo(m)
      layers.current.routes = mod.layerGroup().addTo(m)
      layers.current.traffic = mod.layerGroup().addTo(m)
      layers.current.stops = mod.layerGroup().addTo(m)
      map.current = m
    })
    return () => { gone = true; map.current?.remove(); map.current = null; layers.current.cars.clear() }
  }, [])

  // the data, every second
  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/demo/state', { cache: 'no-store' })
      .then(r => r.json()).then(s => { if (!alive) return; if (s?.error) setError(s.error); else { setError(''); setState(s) } })
      .catch(() => setError('Cannot reach the server'))
    load()
    const t = setInterval(load, 1000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  // draw
  useEffect(() => {
    const mod = L.current, m = map.current, g = layers.current
    if (!mod || !m || !state || !g.routes || !g.stops || !g.traffic) return
    const color = (car: number) => COLORS[[...new Set(state.cars.map(c => c.id))].indexOf(car) % COLORS.length]

    g.routes.clearLayers()
    for (const r of state.routes) {
      mod.geoJSON(r.geojson, { style: { color: r.version === 2 ? '#16a34a' : color(r.car), weight: r.active ? 5 : 3,
        opacity: r.active ? 0.9 : 0.35, dashArray: r.version === 2 ? '8 6' : undefined } }).addTo(g.routes)
    }
    g.traffic.clearLayers()
    for (const t of state.traffic) {
      mod.geoJSON(t.geojson, { style: { color: TRAFFIC_COLOR[t.type] ?? '#f97316', weight: 9, opacity: 0.75 } })
        .bindTooltip(`${t.type}${t.until ? ' until ' + t.until : ''}`).addTo(g.traffic)
    }
    g.stops.clearLayers()
    for (const s of state.stops) {
      if (s.kind === 'clinic') {
        if (s.no === 0) mod.marker([s.lat, s.lng], { icon: mod.divIcon({ className: '', html: '<div style="font-size:18px">🏥</div>', iconSize: [20, 20], iconAnchor: [10, 10] }) })
          .bindTooltip(`Clinic, base of car ${s.car}`).addTo(g.stops)
        continue
      }
      const urgent = (s.priority ?? 0) >= 5
      mod.circleMarker([s.lat, s.lng], { radius: urgent ? 9 : 6, color: urgent ? '#dc2626' : color(s.car), weight: 2,
        fillColor: s.done ? '#94a3b8' : urgent ? '#fecaca' : '#fff', fillOpacity: 1 })
        .bindTooltip(`Patient ${s.patient} · appointment ${s.appointment}<br>pickup ${s.arrive} by car ${s.car} · priority ${s.priority}${s.done ? ' · done' : ''}`)
        .addTo(g.stops)
    }
    const ids = new Set(state.cars.map(c => c.id))
    for (const [id, mk] of g.cars) if (!ids.has(id)) { mk.remove(); g.cars.delete(id) }
    for (const c of state.cars) {
      const html = `<div style="background:${color(c.id)};color:#fff;border-radius:12px;padding:2px 7px;font:600 12px sans-serif;border:2px solid ${c.state === 'rerouted' ? '#16a34a' : '#fff'};box-shadow:0 1px 4px rgba(0,0,0,.4);white-space:nowrap">🚑 ${c.id}</div>`
      const icon = mod.divIcon({ className: '', html, iconSize: [52, 22], iconAnchor: [26, 11] })
      const tip = `Car ${c.id}: ${c.state}${c.to ? ', next ' + c.to : ''}`
      const mk = g.cars.get(c.id)
      if (mk) { mk.setLatLng([c.lat, c.lng]); mk.setIcon(icon); mk.setTooltipContent(tip) }
      else g.cars.set(c.id, mod.marker([c.lat, c.lng], { icon, zIndexOffset: 1000 }).bindTooltip(tip).addTo(m))
    }
  }, [state])

  const newest = state?.events?.[0]
  const fresh = newest && newest.id !== seen
  const counts = state ? state.cars.reduce<Record<string, number>>((a, c) => { a[c.state] = (a[c.state] ?? 0) + 1; return a }, {}) : {}
  const done = state ? state.stops.filter(s => s.kind === 'patient' && s.done).length : 0
  const total = state ? state.stops.filter(s => s.kind === 'patient').length : 0

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', height: '100vh', fontSize: 14 }}>
      <div ref={box} style={{ height: '100%' }} />
      <aside style={{ overflowY: 'auto', padding: 16, borderLeft: '1px solid #e2e8f0', background: '#f8fafc' }}>
        <Link href="/" style={{ fontSize: 12, color: '#2563eb' }}>← Back to Careway</Link>
        <h2 style={{ margin: '8px 0 2px' }}>Live dispatch</h2>
        <div style={{ color: '#64748b' }}>Taipei City · {state?.now ?? 'loading'}</div>
        {error && <p style={{ color: '#dc2626' }}>{error}</p>}
        {state && <>
          <p style={{ margin: '12px 0 4px' }}><b>{state.cars.length}</b> cars · <b>{done}/{total}</b> pickups done</p>
          <p style={{ margin: 0, color: '#475569' }}>{Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(' · ')}</p>
          <p style={{ margin: '4px 0 0', color: '#475569' }}>{state.traffic.length} traffic alert(s) active</p>
          <h3 style={{ marginTop: 16 }}>Events</h3>
          {state.events.length === 0 && <p style={{ color: '#94a3b8' }}>No events yet</p>}
          {state.events.map(e => (
            <div key={e.id} onClick={() => { setSeen(e.id); if (e.lat && e.lng) map.current?.flyTo([e.lat, e.lng], 15) }}
              style={{ cursor: 'pointer', background: '#fff', borderRadius: 8, padding: 10, marginBottom: 8,
                borderLeft: `4px solid ${e.kind === 'accident' || e.kind === 'priority' ? '#dc2626' : e.kind === 'roadblock' ? '#111827' : '#f97316'}`,
                boxShadow: fresh && e.id === newest?.id ? '0 0 0 2px #fca5a5' : '0 1px 2px rgba(0,0,0,.06)' }}>
              <div style={{ fontWeight: 600 }}>{e.at} · {e.title}</div>
              <div style={{ color: '#475569' }}>{e.detail}</div>
            </div>
          ))}
          <h3 style={{ marginTop: 16 }}>Legend</h3>
          <div style={{ color: '#475569', lineHeight: 1.7 }}>
            🚑 car · ○ pickup (grey = done, red = priority 5)<br />
            <span style={{ color: '#16a34a' }}>- - -</span> new route after an accident<br />
            <span style={{ color: '#f97316' }}>▬</span> heavy traffic · <span style={{ color: '#dc2626' }}>▬</span> accident · <b>▬</b> roadblock
          </div>
        </>}
      </aside>
    </div>
  )
}
