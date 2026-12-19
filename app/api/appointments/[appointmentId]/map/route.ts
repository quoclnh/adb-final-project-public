import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

// Route map of one clinic pickup: patrol car -> patient -> clinic of the doctor.
// Each leg is the fastest road path (pgRouting, see demo.drive in database/demo/demo-setup.sql).
// When no road path is found, the leg is a straight line.

type Point = { role: 'car' | 'patient' | 'clinic'; id: number; name: string; lat: number; lng: number }
type Leg = {
  from: string
  to: string
  geojson: GeoJSON.LineString
  meters: number
  minutes: number
  seconds: number
  road: boolean
}
type RouteOption = {
  id: 'fastest' | 'second-best' | 'third-best' | 'avoid-disruptions'
  label: string
  legs: Leg[]
}

export async function GET(request: Request, { params }: { params: Promise<{ appointmentId: string }> }) {
  const includeOptions = new URL(request.url).searchParams.get('includeOptions') === '1'
  const id = Number((await params).appointmentId)
  if (!Number.isSafeInteger(id) || id < 1) {
    return NextResponse.json({ error: 'A valid appointment ID is required.' }, { status: 400 })
  }
  try {
    const found = await sql<{ appointment_type: string | null; patrol_car_id: number | null; route_time: string | null }>`
      SELECT appointment_type, patrol_car_id, scheduled_start::text AS route_time
      FROM public.appointment WHERE appointment_id = ${id}::integer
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
    const legOptions: Leg[][] = []
    const avoidedLegs: Leg[] = []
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
          leg = {
            from,
            to,
            geojson: line,
            meters: Math.round(row.meters),
            minutes: Math.max(1, Math.round(row.seconds / 60)),
            seconds: row.seconds,
            road: true,
          }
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
        const seconds = meters / 25000 * 3600
        leg = {
          from,
          to,
          geojson: { type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] },
          meters,
          minutes: Math.max(1, Math.round(seconds / 60)),
          seconds,
          road: false,
        }
      }
      legs.push(leg)

      const candidates = [leg]
      if (includeOptions && leg.road) {
        try {
          const alternatives = await sql<{ geojson: string; meters: number; seconds: number; edges: number[] }>`
            WITH ksp AS (
              SELECT *
              FROM pgr_ksp(
                'SELECT id, source, target, cost_s AS cost, reverse_cost_s AS reverse_cost FROM public.ways',
                demo.nearest_vertex(ST_SetSRID(ST_MakePoint(${a.lng}, ${a.lat}), 4326)),
                demo.nearest_vertex(ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)),
                3, true, true
              )
              WHERE edge <> -1
            ),
            top_paths AS (
              SELECT path_id,
                     1.6 * MAX(agg_cost + cost) AS seconds,
                     array_agg(edge ORDER BY path_seq) AS edges
              FROM ksp
              GROUP BY path_id
              ORDER BY seconds, path_id
              LIMIT 50
            ),
            route_geometries AS (
              SELECT k.path_id, t.edges,
                     ST_LineMerge(ST_Collect(
                       CASE WHEN w.source = k.node THEN w.geom ELSE ST_Reverse(w.geom) END
                       ORDER BY k.path_seq
                     )) AS path,
                     MAX(k.agg_cost + k.cost) * 1.6 AS seconds
              FROM ksp k
              JOIN top_paths t USING (path_id)
              JOIN public.ways w ON w.id = k.edge
              GROUP BY k.path_id, t.edges
            )
            SELECT ST_AsGeoJSON(path) AS geojson,
                   ST_Length(path::geography) AS meters,
                   seconds, edges
            FROM route_geometries
            WHERE path IS NOT NULL
            ORDER BY seconds
          `.execute(db)
          if (alternatives.rows.length) {
            candidates.length = 0
            const distinctCandidates: Array<{ leg: Leg; edges: number[] }> = []
            const addDistinctCandidates = (maxOverlap: number) => {
              for (const row of alternatives.rows) {
                if (distinctCandidates.length === 3) break
                const edges = row.edges.map(Number)
                const overlapsExistingRoute = distinctCandidates.some(existing => {
                  const existingEdges = new Set(existing.edges)
                  const sharedEdges = edges.filter(edge => existingEdges.has(edge)).length
                  return sharedEdges / Math.min(edges.length, existing.edges.length) > maxOverlap
                })
                if (overlapsExistingRoute) continue

                const line = JSON.parse(row.geojson) as GeoJSON.LineString
                line.coordinates = [[a.lng, a.lat], ...line.coordinates, [b.lng, b.lat]]
                const candidate: Leg = {
                  from,
                  to,
                  geojson: line,
                  meters: Math.round(row.meters),
                  minutes: Math.max(1, Math.round(row.seconds / 60)),
                  seconds: row.seconds,
                  road: true,
                }
                distinctCandidates.push({ leg: candidate, edges })
              }
            }
            // Favor visibly different corridors, relaxing only if the graph has fewer options.
            addDistinctCandidates(0.6)
            if (distinctCandidates.length < 3) addDistinctCandidates(0.8)
            candidates.push(...distinctCandidates.map(candidate => candidate.leg))
          }
        } catch (error) {
          console.error('K-shortest route calculation failed', error)
        }
      }
      legOptions.push(candidates)

      if (includeOptions && leg.road) {
        try {
          const disruptions = await sql<{ geojson: string | null }>`
            SELECT ST_AsGeoJSON(ST_Collect(tc.road_section)) AS geojson
            FROM public.traffic_condition tc
            WHERE tc.start_time <= COALESCE(${appt.route_time}::timestamp, LOCALTIMESTAMP)
              AND (tc.end_time IS NULL OR tc.end_time > COALESCE(${appt.route_time}::timestamp, LOCALTIMESTAMP))
              AND ST_DWithin(
                tc.road_section::geography,
                ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(leg.geojson)}), 4326)::geography,
                20
              )
          `.execute(db)
          const avoidGeoJson = disruptions.rows[0]?.geojson
          if (!avoidGeoJson) {
            avoidedLegs.push(leg)
          } else {
            const alternate = await sql<{ geojson: string; meters: number; seconds: number }>`
              SELECT ST_AsGeoJSON(d.path) AS geojson,
                     ST_Length(d.path::geography) AS meters,
                     d.seconds
              FROM demo.drive(
                demo.nearest_vertex(ST_SetSRID(ST_MakePoint(${a.lng}, ${a.lat}), 4326)),
                demo.nearest_vertex(ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)),
                ST_SetSRID(ST_GeomFromGeoJSON(${avoidGeoJson}), 4326)
              ) d
              WHERE d.path IS NOT NULL
            `.execute(db)
            const row = alternate.rows[0]
            if (!row) {
              avoidedLegs.push(leg)
            } else {
              const line = JSON.parse(row.geojson) as GeoJSON.LineString
              line.coordinates = [[a.lng, a.lat], ...line.coordinates, [b.lng, b.lat]]
              const alternative: Leg = {
                from,
                to,
                geojson: line,
                meters: Math.round(row.meters),
                minutes: Math.max(1, Math.round(row.seconds / 60)),
                seconds: row.seconds,
                road: true,
              }
              avoidedLegs.push(
                JSON.stringify(alternative.geojson.coordinates) === JSON.stringify(leg.geojson.coordinates)
                  ? leg
                  : alternative,
              )
            }
          }
        } catch (error) {
          console.error('Traffic-avoiding route calculation failed', error)
          avoidedLegs.push(leg)
        }
      } else {
        avoidedLegs.push(leg)
      }
    }
    if (includeOptions) {
      const combinations = legOptions[0] && legOptions[1]
        ? legOptions[0].flatMap(first => legOptions[1].map(second => [first, second]))
        : []
      const compareRoutes = (first: Leg[], second: Leg[]) =>
        first.reduce((sum, leg) => sum + leg.seconds, 0) - second.reduce((sum, leg) => sum + leg.seconds, 0)
        || first.reduce((sum, leg) => sum + leg.meters, 0) - second.reduce((sum, leg) => sum + leg.meters, 0)
      const diverseMainLegRoutes = legOptions[0] && legOptions[1]?.[0]
        ? legOptions[0].map(first => [first, legOptions[1][0]])
        : []
      const rankedRoutes: Leg[][] = []
      const seenRoutes = new Set<string>()
      for (const route of [...diverseMainLegRoutes.sort(compareRoutes), ...combinations.sort(compareRoutes)]) {
        const key = route.map(leg => JSON.stringify(leg.geojson.coordinates)).join('|')
        if (seenRoutes.has(key)) continue
        seenRoutes.add(key)
        rankedRoutes.push(route)
        if (rankedRoutes.length === 3) break
      }
      const routeLabels = ['Fastest route', '2nd-best route', '3rd-best route'] as const
      const routeIds = ['fastest', 'second-best', 'third-best'] as const
      const routeOptions: RouteOption[] = rankedRoutes.map((route, index) => ({
        id: routeIds[index],
        label: routeLabels[index],
        legs: route,
      }))
      const avoidKey = avoidedLegs.map(leg => JSON.stringify(leg.geojson.coordinates)).join('|')
      if (avoidedLegs.length === 2 && !seenRoutes.has(avoidKey)) {
        routeOptions.push({ id: 'avoid-disruptions', label: 'Avoid active disruptions', legs: avoidedLegs })
      }
      return NextResponse.json({
        points: pts.rows,
        legs: routeOptions[0]?.legs || legs,
        route_options: routeOptions,
      })
    }
    return NextResponse.json({ points: pts.rows, legs })
  } catch (error) {
    console.error('Failed to build the route map', error)
    return NextResponse.json({ error: 'Unable to load the route map.' }, { status: 500 })
  }
}
