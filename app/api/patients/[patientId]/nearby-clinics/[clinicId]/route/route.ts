import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

type RoutePoint = {
  latitude: number
  longitude: number
}

function parseId(value: string) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string; clinicId: string }> },
) {
  const { patientId: rawPatientId, clinicId: rawClinicId } = await context.params
  const patientId = parseId(rawPatientId)
  const clinicId = parseId(rawClinicId)
  if (patientId === null || clinicId === null) {
    return NextResponse.json({ error: 'Valid patient and clinic IDs are required.' }, { status: 400 })
  }

  try {
    const result = await sql<{
      patient_latitude: number | null
      patient_longitude: number | null
      clinic_latitude: number | null
      clinic_longitude: number | null
    }>`
      SELECT
        ST_Y(p.current_location)::float8 AS patient_latitude,
        ST_X(p.current_location)::float8 AS patient_longitude,
        ST_Y(c.clinic_location)::float8 AS clinic_latitude,
        ST_X(c.clinic_location)::float8 AS clinic_longitude
      FROM patient p
      CROSS JOIN clinic c
      WHERE p.patient_id = ${patientId}
        AND c.clinic_id = ${clinicId}
    `.execute(db)
    const endpoints = result.rows[0]
    if (!endpoints) {
      return NextResponse.json({ error: 'Patient or clinic not found.' }, { status: 404 })
    }
    if (
      endpoints.patient_latitude == null ||
      endpoints.patient_longitude == null
    ) {
      return NextResponse.json({ error: 'The patient has no saved current location.' }, { status: 400 })
    }
    if (
      endpoints.clinic_latitude == null ||
      endpoints.clinic_longitude == null
    ) {
      return NextResponse.json({ error: 'The selected clinic has no saved location.' }, { status: 400 })
    }

    const from: RoutePoint = {
      latitude: endpoints.patient_latitude,
      longitude: endpoints.patient_longitude,
    }
    const to: RoutePoint = {
      latitude: endpoints.clinic_latitude,
      longitude: endpoints.clinic_longitude,
    }

    try {
      const routed = await sql<{ geojson: string; meters: number; seconds: number }>`
        SELECT
          ST_AsGeoJSON(d.path) AS geojson,
          ST_Length(d.path::geography)::float8 AS meters,
          d.seconds::float8 AS seconds
        FROM demo.drive(
          demo.nearest_vertex(ST_SetSRID(ST_MakePoint(${from.longitude}, ${from.latitude}), 4326)),
          demo.nearest_vertex(ST_SetSRID(ST_MakePoint(${to.longitude}, ${to.latitude}), 4326))
        ) d
        WHERE d.path IS NOT NULL
      `.execute(db)
      const route = routed.rows[0]
      if (route) {
        const geojson = JSON.parse(route.geojson) as GeoJSON.LineString
        geojson.coordinates = [
          [from.longitude, from.latitude],
          ...geojson.coordinates,
          [to.longitude, to.latitude],
        ]
        return NextResponse.json({
          from,
          to,
          route: geojson,
          meters: Math.round(route.meters),
          minutes: Math.max(1, Math.round(route.seconds / 60)),
          road: true,
        })
      }
    } catch (error) {
      console.error('Road routing failed for patient clinic search; using a straight line', error)
    }

    const direct = await sql<{ meters: number }>`
      SELECT ST_Distance(
        ST_SetSRID(ST_MakePoint(${from.longitude}, ${from.latitude}), 4326)::geography,
        ST_SetSRID(ST_MakePoint(${to.longitude}, ${to.latitude}), 4326)::geography
      )::float8 AS meters
    `.execute(db)
    const meters = Math.round(direct.rows[0]?.meters ?? 0)
    return NextResponse.json({
      from,
      to,
      route: {
        type: 'LineString',
        coordinates: [
          [from.longitude, from.latitude],
          [to.longitude, to.latitude],
        ],
      },
      meters,
      minutes: Math.max(1, Math.round(meters / 25000 * 60)),
      road: false,
    })
  } catch (error) {
    console.error('Failed to calculate route to clinic', error)
    return NextResponse.json({ error: 'Unable to calculate a route to the selected clinic.' }, { status: 500 })
  }
}
