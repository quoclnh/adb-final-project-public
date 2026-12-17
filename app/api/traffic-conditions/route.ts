import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const start = searchParams.get('start') || null
  const end = searchParams.get('end') || null
  const conditionType = searchParams.get('type') || null
  try {
    const result = await sql`
      SELECT
        condition_id,
        condition_type,
        ST_AsGeoJSON(road_section) AS road_section,
        travel_time::TEXT,
        to_char(start_time, 'YYYY-MM-DD HH24:MI:SS') AS start_time,
        to_char(end_time, 'YYYY-MM-DD HH24:MI:SS') AS end_time
      FROM get_traffic_conditions(
        ${start}::TIMESTAMP,
        ${end}::TIMESTAMP,
        ${conditionType}::VARCHAR
      )
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load traffic conditions', error)
    return NextResponse.json({ error: 'Unable to load traffic conditions' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const type = String(body.conditionType ?? body.condition_type ?? '')
  const coordinates = body.coordinates
  const travelTime = String(body.travelTime ?? body.travel_time ?? '')
  const start = String(body.startTime ?? body.start_time ?? '')
  const end = body.endTime ?? body.end_time
  const conditionId = body.conditionId ?? body.condition_id
  if (!type || !coordinates || !travelTime || !start) return NextResponse.json({ error: 'Traffic condition fields are required' }, { status: 400 })
  try {
    const result = await sql<{ save_traffic_condition: number }>`
      SELECT save_traffic_condition(
        ${type}::VARCHAR,
        ST_GeomFromGeoJSON(${JSON.stringify(coordinates)})::GEOMETRY(LineString, 4326),
        ${travelTime}::INTERVAL,
        ${start}::TIMESTAMP,
        ${end == null || end === '' ? null : String(end)}::TIMESTAMP,
        ${conditionId == null ? null : Number(conditionId)}::INT
      )
    `.execute(db)
    return NextResponse.json({ condition_id: result.rows[0]?.save_traffic_condition }, { status: 201 })
  } catch (error) {
    console.error('Failed to save traffic condition', error)
    return NextResponse.json({ error: 'Unable to save traffic condition' }, { status: 400 })
  }
}
