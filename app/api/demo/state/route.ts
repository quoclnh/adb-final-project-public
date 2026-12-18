import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

// Cars, routes, stops, active traffic and past events at the demo time.
export async function GET() {
  try {
    const r = await sql<{ s: unknown }>`SELECT demo.state() AS s`.execute(db)
    return NextResponse.json(r.rows[0]?.s ?? null)
  } catch (error) {
    console.error('Failed to read demo state', error)
    return NextResponse.json({ error: 'Demo data not installed' }, { status: 500 })
  }
}
