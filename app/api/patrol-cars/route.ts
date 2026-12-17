import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(request: Request) {
  const patrolCarId = new URL(request.url).searchParams.get('patrolCarId')
  try {
    const result = await sql`
      SELECT
        patrol_car_id,
        is_available,
        longitude,
        latitude
      FROM get_patrol_car_status(${patrolCarId ? Number(patrolCarId) : null}::INT)
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patrol car status', error)
    return NextResponse.json({ error: 'Unable to load patrol car status' }, { status: 500 })
  }
}
