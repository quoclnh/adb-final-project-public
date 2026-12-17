import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ crewMemberId: string }> },
) {
  const crewMemberId = Number((await context.params).crewMemberId)
  if (!Number.isInteger(crewMemberId) || crewMemberId < 1) return NextResponse.json({ error: 'Invalid crew member ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const isAvailable = body.isAvailable ?? body.is_available
  if (typeof isAvailable !== 'boolean') return NextResponse.json({ error: 'is_available is required' }, { status: 400 })
  try {
    await sql`SELECT update_crew_availability(${crewMemberId}, ${isAvailable}::BOOLEAN)`.execute(db)
    return NextResponse.json({ crew_member_id: crewMemberId, updated: true })
  } catch (error) {
    console.error('Failed to update crew availability', error)
    return NextResponse.json({ error: 'Unable to update crew availability' }, { status: 400 })
  }
}
