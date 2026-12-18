import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

// Route map of one clinic pickup: patrol car -> patient -> clinic of the doctor.
// Each leg is the fastest road path (pgRouting, see demo.drive in database/demo/demo-setup.sql).
// When no road path is found, the leg is a straight line.

type Point = { role: 'car' | 'patient' | 'clinic'; id: number; name: string; lat: number; lng: number }
type Leg = { from: string; to: string; geojson: GeoJSON.LineString; meters: number; minutes: number; road: boolean }

export async function GET(_request: Request, { params }: { params: Promise<{ appointmentId: string }> }) {
  const id = Number((await params).appointmentId)
  if (!Number.isSafeInteger(id) || id < 1) {
    return NextResponse.json({ error: 'A valid appointment ID is required.' }, { status: 400 })
  }
  try {
    const found = await sql<{ appointment_type: string | null; patrol_car_id: number | null }>`
      SELECT appointment_type, patrol_car_id FROM public.appointment WHERE appointment_id = ${id}::integer
    `.execute(db)
    const appt = found.rows[0]
    if (!appt) return NextResponse.json({ error: 'Appointment not found.' }, { status: 404 })
    if (appt.appointment_type !== 'Clinic pickup' || appt.patrol_car_id == null) {
      return NextResponse.json({ error: 'Only clinic pickups with a patrol car have a route map.' }, { status: 409 })
    }

    const pts = await sql<Point>`
      SELECT 'car' AS role, pc.patrol_car_id AS id, 'Patrol car ' || pc.patrol_car_id AS name,
             ST_Y(pc.current_location) AS lat, ST_X(pc.current_location) AS lng
      FROM public.appointment a JOIN public.patrol_car pc ON pc.patrol_car_id = a.patrol_car_id
      WHERE a.appointment_id = ${id}::integer AND pc.current_location IS NOT NULL
      UNION ALL
      SELECT 'patient', p.patient_id, p.full_name,
             ST_Y(COALESCE(a.pickup_location, p.current_location)), ST_X(COALESCE(a.pickup_location, p.current_location))
      FROM public.appointment a JOIN public.patient p ON p.patient_id = a.patient_id
      WHERE a.appointment_id = ${id}::integer AND COALESCE(a.pickup_location, p.current_location) IS NOT NULL
      UNION ALL
      SELECT 'clinic', c.clinic_id, COALESCE(NULLIF(c.clinic_name, ''), 'Clinic ' || c.clinic_id),
             ST_Y(c.clinic_location), ST_X(c.clinic_location)
      FROM public.appointment a JOIN public.doctor d ON d.doctor_id = a.doctor_id
      JOIN public.clinic c ON c.clinic_id = d.clinic_id
      WHERE a.appointment_id = ${id}::integer AND c.clinic_location IS NOT NULL
    `.execute(db)
    const byRole: Record<string, Point | undefined> = Object.fromEntries(pts.rows.map(p => [p.role, p]))

    const legs: Leg[] = []
    for (const [from, to] of [['car', 'patient'], ['patient', 'clinic']] as const) {
      const a = byRole[from], b = byRole[to]
      if (!a || !b) continue
      let leg: Leg | null = null
      try {
        const r = await sql<{ geojson: string; meters: number; seconds: number }>`
          SELECT ST_AsGeoJSON(d.path) AS geojson, ST_Length(d.path::geography) AS meters, d.seconds
          FROM demo.drive(
            demo.nearest_vertex(ST_SetSRID(ST_MakePoint(${a.lng}, ${a.lat}), 4326)),
            demo.nearest_vertex(ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326))) d
          WHERE d.path IS NOT NULL
        `.execute(db)
        const row = r.rows[0]
        if (row) {
          const line = JSON.parse(row.geojson) as GeoJSON.LineString
          // join the road path to the exact start and end points
          line.coordinates = [[a.lng, a.lat], ...line.coordinates, [b.lng, b.lat]]
          leg = { from, to, geojson: line, meters: Math.round(row.meters),
                  minutes: Math.max(1, Math.round(row.seconds / 60)), road: true }
        }
      } catch (error) {
        console.error('Road routing failed, using a straight line', error)
      }
      if (!leg) {
        const s = await sql<{ meters: number }>`
          SELECT ST_Distance(ST_SetSRID(ST_MakePoint(${a.lng}, ${a.lat}), 4326)::geography,
                             ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)::geography) AS meters
        `.execute(db)
        const meters = Math.round(s.rows[0]?.meters ?? 0)
        // about 25 km/h in the city
        leg = { from, to, geojson: { type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] },
                meters, minutes: Math.max(1, Math.round(meters / 25000 * 60)), road: false }
      }
      legs.push(leg)
    }
    return NextResponse.json({ points: pts.rows, legs })
  } catch (error) {
    console.error('Failed to build the route map', error)
    return NextResponse.json({ error: 'Unable to load the route map.' }, { status: 500 })
  }
}
