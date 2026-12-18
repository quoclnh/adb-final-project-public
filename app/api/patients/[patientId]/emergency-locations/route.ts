import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const id = Number((await context.params).patientId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  try {
    const result = await sql`
      SELECT patient_id, location_no, longitude, latitude, emergency_address
      FROM get_emergency_locations(${id})
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load emergency locations', error)
    return NextResponse.json({ error: 'Unable to load emergency locations' }, { status: 500 })
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ patientId: string }> },
) {
  const id = Number((await context.params).patientId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid patient ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const locationNo = Number(body.locationNo ?? body.location_no)
  const longitude = Number(body.longitude)
  const latitude = Number(body.latitude)
  if (!Number.isInteger(locationNo) || !Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return NextResponse.json({ error: 'Location number and coordinates are required' }, { status: 400 })
  }
  try {
    await sql`
      SELECT save_emergency_location(
        ${id},
        ${locationNo},
        ST_SetSRID(ST_MakePoint(${longitude}::FLOAT8, ${latitude}::FLOAT8), 4326)
      )
    `.execute(db)
    return NextResponse.json({ patient_id: id, location_no: locationNo, updated: true })
  } catch (error) {
    console.error('Failed to save emergency location', error)
    return NextResponse.json({ error: 'Unable to save emergency location' }, { status: 400 })
  }
}
