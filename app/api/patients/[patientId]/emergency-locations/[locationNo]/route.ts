import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ patientId: string; locationNo: string }> },
) {
  const { patientId: rawPatientId, locationNo: rawLocationNo } = await context.params
  const patientId = Number(rawPatientId)
  const locationNo = Number(rawLocationNo)
  if (!Number.isInteger(patientId) || patientId < 1 || !Number.isInteger(locationNo) || locationNo < 1) {
    return NextResponse.json({ error: 'Invalid patient or location ID' }, { status: 400 })
  }
  try {
    await sql`SELECT delete_emergency_location(${patientId}, ${locationNo})`.execute(db)
    return NextResponse.json({ patient_id: patientId, location_no: locationNo, deleted: true })
  } catch (error) {
    console.error('Failed to delete emergency location', error)
    return NextResponse.json({ error: 'Unable to delete emergency location' }, { status: 400 })
  }
}
