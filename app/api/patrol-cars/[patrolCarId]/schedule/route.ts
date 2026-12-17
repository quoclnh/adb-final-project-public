import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  request: Request,
  context: { params: Promise<{ patrolCarId: string }> },
) {
  const id = Number((await context.params).patrolCarId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patrol car ID' }, { status: 400 })
  const { searchParams } = new URL(request.url)
  try {
    const result = await sql`
      SELECT patrol_car_id, to_char(operation_day, 'YYYY-MM-DD') AS operation_day, hours_available
      FROM get_patrol_car_schedule(
        ${id},
        ${searchParams.get('start') || null}::DATE,
        ${searchParams.get('end') || null}::DATE
      )
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patrol car schedule', error)
    return NextResponse.json({ error: 'Unable to load patrol car schedule' }, { status: 500 })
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
  const hours = Number(body.hoursAvailable ?? body.hours_available)
  if (!day || !Number.isFinite(hours)) return NextResponse.json({ error: 'Operation day and hours are required' }, { status: 400 })
  try {
    await sql`SELECT save_patrol_car_schedule(${id}, ${day}::DATE, ${hours}::NUMERIC(4,1))`.execute(db)
    return NextResponse.json({ patrol_car_id: id, operation_day: day, updated: true })
  } catch (error) {
    console.error('Failed to save patrol car schedule', error)
    return NextResponse.json({ error: 'Unable to save patrol car schedule' }, { status: 400 })
  }
}
