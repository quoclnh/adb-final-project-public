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
    const result = await sql`SELECT * FROM get_patrol_car_crew(${id})`.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load patrol car crew', error)
    return NextResponse.json({ error: 'Unable to load patrol car crew' }, { status: 500 })
  }
}
