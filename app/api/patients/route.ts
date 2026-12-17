import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export async function GET() {
  try {
    const patients = await db
      .selectFrom('patient')
      .select(['patient_id', 'full_name'])
      .orderBy('patient_id')
      .execute()

    return NextResponse.json(patients)
  } catch (error) {
    console.error('Failed to load patients', error)
    return NextResponse.json(
      { error: 'Unable to load patients' },
      { status: 500 },
    )
  }
}
