'use client'

import { useEffect, useRef, useState } from 'react'

export type RoutePoint = {
  role: 'car' | 'patient' | 'clinic'
  id: number
  name: string
  lat: number
  lng: number
}

export type SuggestedRouteLeg = {
  from: string
  to: string
  geojson: GeoJSON.LineString
  meters: number
  minutes: number
  road: boolean
}

export function RouteProposalMap({ points, legs }: { points: RoutePoint[]; legs: SuggestedRouteLeg[] }) {
  const container = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let disposed = false
    let map: import('leaflet').Map | null = null

    import('leaflet').then(L => {
      if (disposed || !container.current) return

      map = L.map(container.current, { scrollWheelZoom: false }).setView([24.804, 120.971], 12)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map)

      const bounds = L.latLngBounds([])
      legs.forEach((leg, index) => {
        const layer = L.geoJSON(leg.geojson, {
          style: { color: index === 0 ? '#2879c7' : '#16a085', weight: 6, opacity: 0.9 },
        }).addTo(map!)
        layer.bindTooltip(`${leg.from} → ${leg.to}: ${(leg.meters / 1000).toFixed(1)} km · ${leg.minutes} min`)
        bounds.extend(layer.getBounds())
      })

      points.forEach(point => {
        const marker = L.circleMarker([point.lat, point.lng], {
          radius: 8,
          color: '#fff',
          weight: 2,
          fillColor: point.role === 'car' ? '#2879c7' : point.role === 'patient' ? '#16a085' : '#8b5cf6',
          fillOpacity: 1,
        }).addTo(map!)
        marker.bindTooltip(point.name)
        bounds.extend(marker.getLatLng())
      })

      if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15 })
      setError('')
    }).catch(reason => {
      console.error('Failed to initialize the route proposal map', reason)
      if (!disposed) setError('The route map could not be loaded.')
    })

    return () => {
      disposed = true
      map?.remove()
    }
  }, [points, legs])

  return <>
    <div className="careOperationsRouteMap" ref={container} aria-label="Map of optimized route proposal" />
    {error && <p role="alert">{error}</p>}
  </>
}
