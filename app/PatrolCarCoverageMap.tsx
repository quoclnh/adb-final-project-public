'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { Map as LeafletMap } from 'leaflet'

export type PatrolCarCoverageArea = {
  operation_day: string
  area_id: number
  start_hour: string
  end_hour: string
  area_geojson: GeoJSON.Polygon
  car_latitude: number | null
  car_longitude: number | null
}

export function PatrolCarCoverageMap({
  areas,
  carId,
  visibleAreaIds,
}: {
  areas: PatrolCarCoverageArea[]
  carId: number
  visibleAreaIds: number[]
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    let disposed = false
    let map: LeafletMap | null = null

    import('leaflet').then(L => {
      if (disposed || !containerRef.current) return

      let south = Number.POSITIVE_INFINITY
      let north = Number.NEGATIVE_INFINITY
      let west = Number.POSITIVE_INFINITY
      let east = Number.NEGATIVE_INFINITY
      const visibleAreas = areas.filter(area =>
        visibleAreaIds.includes(area.area_id),
      )
      const car = areas.find(
        area => area.car_latitude != null && area.car_longitude != null,
      )
      const includePoint = (latitude: number, longitude: number) => {
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return
        south = Math.min(south, latitude)
        north = Math.max(north, latitude)
        west = Math.min(west, longitude)
        east = Math.max(east, longitude)
      }

      for (const area of visibleAreas) {
        for (const ring of area.area_geojson.coordinates) {
          for (const [longitude, latitude] of ring) {
            includePoint(latitude, longitude)
          }
        }
      }
      if (car?.car_latitude != null && car.car_longitude != null) {
        includePoint(car.car_latitude, car.car_longitude)
      }

      const hasBounds = [south, north, west, east].every(Number.isFinite)
      const span = hasBounds ? Math.max(north - south, east - west, 0.002) : 1
      const zoom = hasBounds
        ? Math.max(8, Math.min(14, Math.floor(Math.log2(360 / span)) - 1))
        : 11
      const center: [number, number] = hasBounds
        ? [(south + north) / 2, (west + east) / 2]
        : [24.804, 120.971]

      map = L.map(containerRef.current, {scrollWheelZoom: false}).setView(
        center,
        zoom,
      )
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map)
      for (const area of visibleAreas) {
        L.geoJSON(area.area_geojson, {
          style: {
            color: '#6b4ce6',
            weight: 3,
            fillColor: '#8b5cf6',
            fillOpacity: 0.18,
          },
        }).addTo(map).bindTooltip(
          `Area #${area.area_id} · ${area.start_hour.slice(0, 5)}–${area.end_hour.slice(0, 5)}`,
        )
      }
      if (car?.car_latitude != null && car.car_longitude != null) {
        L.circleMarker([car.car_latitude, car.car_longitude], {
          radius: 8,
          color: '#fff',
          weight: 3,
          fillColor: '#1d4ed8',
          fillOpacity: 1,
        }).addTo(map).bindTooltip(`Patrol car ${carId} current location`)
      }
      setError('')
    }).catch(reason => {
      if (!disposed) {
        console.error('Failed to display patrol car coverage map', reason)
        setError('Coverage map could not be loaded.')
      }
    })
    return () => {
      disposed = true
      if (map) {
        try {
          map.remove()
        } catch (reason) {
          console.error('Failed to clean up patrol car coverage map', reason)
        }
      }
    }
  }, [areas, carId, visibleAreaIds])

  return <>
    <div className="fleetCoverageMap" ref={containerRef} aria-label={`Coverage areas for patrol car ${carId}`} />
    {error && <p role="alert">{error}</p>}
  </>
}
