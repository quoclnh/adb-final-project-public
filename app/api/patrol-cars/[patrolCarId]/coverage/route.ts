import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  request: Request,
  context: { params: Promise<{ patrolCarId: string }> },
) {
  const id = Number((await context.params).patrolCarId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patrol car ID' }, { status: 400 })
  const day = new URL(request.url).searchParams.get('day') || null
  const parsedDay = day && /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? new Date(`${day}T00:00:00Z`)
    : null
  if (day && (
    !parsedDay ||
    !Number.isFinite(parsedDay.getTime()) ||
    parsedDay.toISOString().slice(0, 10) !== day
  )) {
    return NextResponse.json({ error: 'Invalid coverage date' }, { status: 400 })
  }
  try {
    const defaultDay = day
      ? day
      : (await sql<{ day: string }>`
          SELECT to_char(demo.now()::date, 'YYYY-MM-DD') AS day
        `.execute(db)).rows[0].day
    const result = await sql<{
      patrol_car_id: number
      operation_day: string
      area_id: number
      start_hour: string
      end_hour: string
      area_geojson: string
      car_latitude: number | null
      car_longitude: number | null
    }>`
      SELECT
        coverage.patrol_car_id,
        to_char(coverage.operation_day, 'YYYY-MM-DD') AS operation_day,
        coverage.area_id,
        coverage.start_hour::TEXT AS start_hour,
        coverage.end_hour::TEXT AS end_hour,
        ST_AsGeoJSON(area.geographical_area) AS area_geojson,
        ST_Y(car.current_location)::float8 AS car_latitude,
        ST_X(car.current_location)::float8 AS car_longitude
      FROM get_patrol_car_coverage(
        ${id},
        ${defaultDay}::DATE
      ) AS coverage
      JOIN public.area AS area USING (area_id)
      JOIN public.patrol_car AS car USING (patrol_car_id)
      ORDER BY coverage.start_hour, coverage.area_id
    `.execute(db)
    return NextResponse.json(
      result.rows.map(row => ({
        ...row,
        area_geojson: JSON.parse(row.area_geojson),
      })),
      { headers: { 'X-Operation-Day': defaultDay } },
    )
  } catch (error) {
    console.error('Failed to load patrol car coverage', error)
    return NextResponse.json({ error: 'Unable to load patrol car coverage' }, { status: 500 })
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ patrolCarId: string }> },
) {
  const id = Number((await context.params).patrolCarId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patrol car ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const day = String(body.operationDay ?? body.operation_day ?? '')
  const areaId = Number(body.areaId ?? body.area_id)
  const start = String(body.startHour ?? body.start_hour ?? '')
  const end = String(body.endHour ?? body.end_hour ?? '')
  if (!day || !Number.isInteger(areaId) || !start || !end) return NextResponse.json({ error: 'Coverage fields are required' }, { status: 400 })
  try {
    await sql`SELECT save_patrol_car_coverage(${id}, ${day}::DATE, ${areaId}, ${start}::TIME, ${end}::TIME)`.execute(db)
    return NextResponse.json({ patrol_car_id: id, operation_day: day, area_id: areaId, updated: true })
  } catch (error) {
    console.error('Failed to save patrol car coverage', error)
    return NextResponse.json({ error: 'Unable to save patrol car coverage' }, { status: 400 })
  }
}
