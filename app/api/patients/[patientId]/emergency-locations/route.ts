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
      SELECT patient_id, location_no,
             ST_X(location)::FLOAT8 AS longitude,
             ST_Y(location)::FLOAT8 AS latitude,
             emergency_address
      FROM public.emergency_location
      WHERE patient_id = ${id}
      ORDER BY location_no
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
  const emergencyAddress = typeof body.emergency_address === 'string' ? body.emergency_address.trim() : ''
  const longitude = body.longitude == null || body.longitude === '' ? NaN : Number(body.longitude)
  const latitude = body.latitude == null || body.latitude === '' ? NaN : Number(body.latitude)
  if (!Number.isInteger(locationNo) || locationNo < 1 || !emergencyAddress || emergencyAddress.length > 500
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return NextResponse.json({ error: 'Location number, address and valid coordinates are required' }, { status: 400 })
  }
  try {
    await sql`
      SELECT save_emergency_location(
        ${id},
        ${locationNo},
        ST_SetSRID(ST_MakePoint(${longitude}::FLOAT8, ${latitude}::FLOAT8), 4326),
        ${emergencyAddress}::TEXT
      )
    `.execute(db)
    return NextResponse.json({ patient_id: id, location_no: locationNo, updated: true })
  } catch (error) {
    console.error('Failed to save emergency location', error)
    return NextResponse.json({ error: 'Unable to save emergency location' }, { status: 400 })
  }
}
