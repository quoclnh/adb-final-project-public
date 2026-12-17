import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  _request: Request,
  context: { params: Promise<{ patrolCarId: string }> },
) {
  const id = Number((await context.params).patrolCarId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patrol car ID' }, { status: 400 })
  try {
    const result = await sql`SELECT * FROM get_patrol_car_equipment(${id})`.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patrol car equipment', error)
    return NextResponse.json({ error: 'Unable to load patrol car equipment' }, { status: 500 })
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ patrolCarId: string }> },
) {
  const patrolCarId = Number((await context.params).patrolCarId)
  if (!Number.isInteger(patrolCarId) || patrolCarId < 1) return NextResponse.json({ error: 'Invalid patrol car ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const equipmentId = Number(body.equipmentId ?? body.equipment_id)
  const isAvailable = body.isAvailable ?? body.is_available
  if (!Number.isInteger(equipmentId) || typeof isAvailable !== 'boolean') return NextResponse.json({ error: 'Equipment ID and is_available are required' }, { status: 400 })
  try {
    await sql`SELECT update_equipment_status(${patrolCarId}, ${equipmentId}, ${isAvailable}::BOOLEAN)`.execute(db)
    return NextResponse.json({ patrol_car_id: patrolCarId, equipment_id: equipmentId, updated: true })
  } catch (error) {
    console.error('Failed to update equipment status', error)
    return NextResponse.json({ error: 'Unable to update equipment status' }, { status: 400 })
  }
}
