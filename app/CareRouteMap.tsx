'use client'

import { useEffect, useRef, useState } from 'react'
import type { Map as LeafletMap } from 'leaflet'

export type RouteLeg = {
  route_plan_id: number
  plan_type: string
  plan_status: string
  route_color: string
  leg_order: number
  leg_type: string
  distance_m: number | null
  travel_time: string | null
  path_geojson: string
}

export function CareRouteMap({ legs }: { legs: RouteLeg[] }) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let disposed = false
    let map: LeafletMap | null = null

    import('leaflet').then(L => {
      if (disposed || !container.current) return

      map = L.map(container.current, { scrollWheelZoom: false })
        .setView([24.804, 120.971], 12)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map)

      const bounds = L.latLngBounds([])
      legs.forEach(leg => {
        try {
          const feature = JSON.parse(leg.path_geojson)
          const color = leg.route_color === 'red' ? '#c74747' : '#2879c7'
          const layer = L.geoJSON(feature, {
            style: { color, weight: 5, opacity: 0.85 },
          }).addTo(map!)
          bounds.extend(layer.getBounds())
        } catch (reason) {
          console.error('Unable to render a saved route geometry', reason)
          setError('A saved route could not be displayed.')
        }
      })
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24] })
      mapRef.current = map
    }).catch(reason => {
      console.error('Failed to initialize the route map', reason)
      if (!disposed) setError('The route map could not be loaded.')
    })

    return () => {
      disposed = true
      map?.remove()
      mapRef.current = null
    }
  }, [legs])

  return <>
    <div className="careOperationsRouteMap" ref={container} aria-label="Appointment route comparison map" />
    {error && <p role="alert">{error}</p>}
  </>
}
