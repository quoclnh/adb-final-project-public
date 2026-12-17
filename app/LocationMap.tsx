'use client'
import { useEffect, useRef, useState } from 'react'
import type { Map as LeafletMap, Marker as LeafletMarker } from 'leaflet'

type Props = {
  latitude: number | null
  longitude: number | null
  onChange?: (latitude: number, longitude: number) => void
  interactive?: boolean
}

const defaultCenter: [number, number] = [24.804, 120.971]

export function LocationMap({latitude, longitude, onChange, interactive = true}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const markerRef = useRef<LeafletMarker | null>(null)
  const onChangeRef = useRef(onChange || (() => {}))
  const initialLocationRef = useRef({latitude, longitude})
  const [mapError, setMapError] = useState('')

  useEffect(() => {
    onChangeRef.current = onChange || (() => {})
  }, [onChange])

  useEffect(() => {
    let disposed = false
    let map: LeafletMap | null = null
    let resizeObserver: ResizeObserver | null = null

    import('leaflet').then(L => {
      if (disposed || !containerRef.current) return

      const {latitude: initialLatitude, longitude: initialLongitude} = initialLocationRef.current
      const hasLocation = initialLatitude !== null && initialLongitude !== null
      const center: [number, number] = hasLocation
        ? [initialLatitude, initialLongitude]
        : defaultCenter

      map = L.map(containerRef.current, {scrollWheelZoom: false})
        .setView(center, hasLocation ? 15 : 12)

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map)

      const markerIcon = L.divIcon({
        className: 'profileMapMarker',
        html: '<span></span>',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      })

      const setLocation = (lat: number, lng: number) => {
        if (!map || !containerRef.current) return
        const point = L.latLng(lat, lng)
        if (!markerRef.current) {
          markerRef.current = L.marker(point, {icon: markerIcon, draggable: interactive}).addTo(map)
          markerRef.current.on('dragend', () => {
            const moved = markerRef.current?.getLatLng()
            if (moved) onChangeRef.current(moved.lat, moved.lng)
          })
        } else {
          markerRef.current.setLatLng(point)
        }
        onChangeRef.current(lat, lng)
      }

      if (hasLocation) {
        markerRef.current = L.marker(center, {icon: markerIcon, draggable: interactive}).addTo(map)
        markerRef.current.on('dragend', () => {
          const moved = markerRef.current?.getLatLng()
          if (moved) onChangeRef.current(moved.lat, moved.lng)
        })
      }

      if (interactive) map.on('click', event => setLocation(event.latlng.lat, event.latlng.lng))
      mapRef.current = map
      resizeObserver = new ResizeObserver(() => map?.invalidateSize())
      resizeObserver.observe(containerRef.current)
      setMapError('')
    }).catch(error => {
      if (!disposed) {
        console.error('Failed to initialize the location map', error)
        setMapError('The map could not be loaded.')
      }
    })

    return () => {
      disposed = true
      resizeObserver?.disconnect()
      map?.remove()
      mapRef.current = null
      markerRef.current = null
    }
  }, [interactive])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (latitude === null || longitude === null) {
      if (markerRef.current) {
        map.removeLayer(markerRef.current)
        markerRef.current = null
      }
      return
    }

    import('leaflet').then(L => {
      const point = L.latLng(latitude, longitude)
      if (markerRef.current) {
        markerRef.current.setLatLng(point)
      } else {
        const icon = L.divIcon({
          className: 'profileMapMarker',
          html: '<span></span>',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        })
        markerRef.current = L.marker(point, {icon, draggable: interactive}).addTo(map)
        markerRef.current.on('dragend', () => {
          const moved = markerRef.current?.getLatLng()
          if (moved) onChangeRef.current(moved.lat, moved.lng)
        })
      }
    }).catch(error => {
      console.error('Failed to update the location marker', error)
      setMapError('The selected point could not be shown on the map.')
    })
  }, [latitude, longitude, interactive])

  return <>
    <div className="profileMap" ref={containerRef} aria-label="OpenStreetMap location picker"/>
    {mapError && <p role="alert">{mapError}</p>}
    <p className="mapHint">Click the map or drag the marker to choose the patient location.</p>
  </>
}
