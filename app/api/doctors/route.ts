import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET() {
  try {
    const result = await sql`
      SELECT doctor_id, full_name, specialty, is_available
      FROM doctor
      ORDER BY doctor_id
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load doctors', error)
    return NextResponse.json({ error: 'Unable to load doctors' }, { status: 500 })
  }
}
