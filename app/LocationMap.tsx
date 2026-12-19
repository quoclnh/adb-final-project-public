'use client'
import { useEffect, useRef, useState } from 'react'
import type { GeoJSON as LeafletGeoJSON, Map as LeafletMap, Marker as LeafletMarker } from 'leaflet'

type Props = {
  latitude: number | null
  longitude: number | null
  onChange?: (latitude: number, longitude: number) => void
  interactive?: boolean
  locations?: Array<{
    id: string
    label: string
    latitude: number
    longitude: number
    highlight?: boolean
    markerType?: 'current' | 'emergency'
  }>
  selectedLocationId?: string | null
  onSelectLocation?: (id: string) => void
  fitAllLocations?: boolean
  showPatientMarker?: boolean
  route?: GeoJSON.LineString | null
}

const defaultCenter: [number, number] = [24.804, 120.971]

export function LocationMap({
  latitude,
  longitude,
  onChange,
  interactive = true,
  locations,
  selectedLocationId,
  onSelectLocation,
  fitAllLocations = false,
  showPatientMarker = true,
  route,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const markerRef = useRef<LeafletMarker | null>(null)
  const optionMarkersRef = useRef<Map<string, LeafletMarker>>(new Map())
  const routeLayerRef = useRef<LeafletGeoJSON | null>(null)
  const onChangeRef = useRef(onChange || (() => {}))
  const onSelectRef = useRef(onSelectLocation)
  const initialLocationRef = useRef({latitude, longitude})
  const initialLocationsRef = useRef(locations || [])
  const showPatientMarkerRef = useRef(showPatientMarker)
  const [mapError, setMapError] = useState('')
  const [mapReady, setMapReady] = useState(false)

  useEffect(() => {
    showPatientMarkerRef.current = showPatientMarker
  }, [showPatientMarker])

  useEffect(() => {
    onChangeRef.current = onChange || (() => {})
    onSelectRef.current = onSelectLocation
  }, [onChange, onSelectLocation])

  useEffect(() => {
    const optionMarkers = optionMarkersRef.current
    let disposed = false
    let map: LeafletMap | null = null
    let resizeObserver: ResizeObserver | null = null

    import('leaflet').then(L => {
      if (disposed || !containerRef.current) return

      const {latitude: initialLatitude, longitude: initialLongitude} = initialLocationRef.current
      const firstOption = initialLocationsRef.current[0]
      const hasLocation = showPatientMarkerRef.current && initialLatitude !== null && initialLongitude !== null
      const center: [number, number] = firstOption
        ? [firstOption.latitude, firstOption.longitude]
        : hasLocation ? [initialLatitude, initialLongitude]
        : defaultCenter

      map = L.map(containerRef.current, {scrollWheelZoom: false})
        .setView(center, firstOption || hasLocation ? 15 : 12)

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
      setMapReady(true)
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
      optionMarkers.clear()
    }
  }, [interactive])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return

    if (locations !== undefined) {
      if (!showPatientMarker && markerRef.current) {
        map.removeLayer(markerRef.current)
        markerRef.current = null
      } else if (showPatientMarker && latitude !== null && longitude !== null && !markerRef.current) {
        import('leaflet').then(L => {
          if (!mapRef.current || !containerRef.current || markerRef.current || !showPatientMarkerRef.current) return
          const icon = L.divIcon({
            className: 'profileMapMarker',
            html: '<span></span>',
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          })
          markerRef.current = L.marker([latitude, longitude], {icon, draggable: interactive}).addTo(mapRef.current)
        }).catch(error => {
          console.error('Failed to show the patient location marker', error)
          setMapError('The patient location could not be shown on the map.')
        })
      }

      import('leaflet').then(L => {
        if (routeLayerRef.current) {
          map.removeLayer(routeLayerRef.current)
          routeLayerRef.current = null
        }
        const ids = new Set(locations.map(location => location.id))
        for (const [id, marker] of optionMarkersRef.current) {
          if (!ids.has(id)) {
            map.removeLayer(marker)
            optionMarkersRef.current.delete(id)
          }
        }
        for (const location of locations) {
          const selected = location.id === selectedLocationId
          const icon = L.divIcon({
            className: `pickupMapMarker${location.highlight ? ' nearest' : ''}${location.markerType ? ` ${location.markerType}` : ''}${selected ? ' selected' : ''}`,
            html: '<span></span>',
            iconSize: [28, 28],
            iconAnchor: [14, 14],
          })
          const existing = optionMarkersRef.current.get(location.id)
          if (existing) {
            existing.setLatLng([location.latitude, location.longitude])
            existing.setIcon(icon)
          } else {
            const marker = L.marker([location.latitude, location.longitude], {icon, title: location.label, keyboard: true}).addTo(map)
            marker.bindTooltip(location.label)
            marker.on('click', () => onSelectRef.current?.(location.id))
            optionMarkersRef.current.set(location.id, marker)
          }
        }
        const selected = locations.find(location => location.id === selectedLocationId)
        if (route) {
          routeLayerRef.current = L.geoJSON(route, {
            style: {color: '#2563eb', weight: 5, opacity: 0.85},
          }).addTo(map)
          map.fitBounds(routeLayerRef.current.getBounds(), {padding: [32, 32], maxZoom: 15})
        } else if (fitAllLocations && locations.length > 1) {
          map.fitBounds(L.latLngBounds(locations.map(location => [location.latitude, location.longitude] as [number, number])), {
            padding: [28, 28],
            maxZoom: 15,
          })
        } else if (fitAllLocations && locations.length === 1) {
          map.setView([locations[0].latitude, locations[0].longitude], 15)
        } else if (fitAllLocations) {
          map.setView(defaultCenter, 12)
        } else if (selected) map.setView([selected.latitude, selected.longitude], Math.max(map.getZoom(), 14))
        else if (locations.length > 1) map.fitBounds(L.latLngBounds(locations.map(location => [location.latitude, location.longitude] as [number, number])), {padding: [24, 24]})
        else if (locations.length === 1) map.setView([locations[0].latitude, locations[0].longitude], 15)
      }).catch(error => {
        console.error('Failed to update saved location markers', error)
        setMapError('The saved locations could not be shown on the map.')
      })
      return
    }

    for (const marker of optionMarkersRef.current.values()) {
      map.removeLayer(marker)
    }
    optionMarkersRef.current.clear()
    if (routeLayerRef.current) {
      map.removeLayer(routeLayerRef.current)
      routeLayerRef.current = null
    }

    if (latitude === null || longitude === null) {
      if (markerRef.current) {
        map.removeLayer(markerRef.current)
        markerRef.current = null
      }
      map.setView(defaultCenter, 12)
      return
    }

    import('leaflet').then(L => {
      const point = L.latLng(latitude, longitude)
      map.setView(point, 15)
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
  }, [latitude, longitude, interactive, locations, selectedLocationId, fitAllLocations, showPatientMarker, route, mapReady])

  return <>
    <div className="profileMap" ref={containerRef} aria-label={locations !== undefined ? 'Map of saved pickup locations' : 'OpenStreetMap location picker'}/>
    {mapError && <p role="alert">{mapError}</p>}
    <p className="mapHint">{locations !== undefined ? 'Select a saved marker to choose your pickup point.' : 'Click the map or drag the marker to choose the patient location.'}</p>
  </>
}
