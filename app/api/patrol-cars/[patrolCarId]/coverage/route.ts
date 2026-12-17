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
  try {
    const result = await sql`
      SELECT patrol_car_id, to_char(operation_day, 'YYYY-MM-DD') AS operation_day,
             area_id, start_hour::TEXT, end_hour::TEXT
      FROM get_patrol_car_coverage(${id}, ${day}::DATE)
    `.execute(db)
    return NextResponse.json(result.rows)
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
