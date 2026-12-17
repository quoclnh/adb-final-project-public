import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ patrolCarId: string }> },
) {
  const patrolCarId = Number((await context.params).patrolCarId)
  if (!Number.isInteger(patrolCarId) || patrolCarId < 1) return NextResponse.json({ error: 'Invalid patrol car ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const isAvailable = body.isAvailable ?? body.is_available
  if (typeof isAvailable !== 'boolean') return NextResponse.json({ error: 'is_available is required' }, { status: 400 })
  const longitude = body.longitude
  const latitude = body.latitude
  if ((longitude == null) !== (latitude == null)) return NextResponse.json({ error: 'Longitude and latitude must be provided together' }, { status: 400 })
  try {
    await sql`
      SELECT update_patrol_car_status(
        ${patrolCarId},
        ${isAvailable}::BOOLEAN,
        CASE
          WHEN ${longitude == null ? null : Number(longitude)}::FLOAT8 IS NULL
            OR ${latitude == null ? null : Number(latitude)}::FLOAT8 IS NULL
          THEN NULL
          ELSE ST_SetSRID(ST_MakePoint(
            ${longitude == null ? null : Number(longitude)}::FLOAT8,
            ${latitude == null ? null : Number(latitude)}::FLOAT8
          ), 4326)
        END
      )
    `.execute(db)
    return NextResponse.json({ patrol_car_id: patrolCarId, updated: true })
  } catch (error) {
    console.error('Failed to update patrol car status', error)
    return NextResponse.json({ error: 'Unable to update patrol car status' }, { status: 400 })
  }
}
