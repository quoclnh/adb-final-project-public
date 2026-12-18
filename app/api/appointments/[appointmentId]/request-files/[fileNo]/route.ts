import { NextRequest, NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'
import { readEvidence } from '@/lib/evidence-storage'

// A file that the patient sent with an online consultation request.
// Only the doctor assigned to the appointment can open it.
// Call: /api/appointments/{id}/request-files/{fileNo}?role=Doctor&actor={doctorId}
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ appointmentId: string; fileNo: string }> },
) {
  const { appointmentId: rawId, fileNo: rawNo } = await context.params
  const appointmentId = Number(rawId)
  const fileNo = Number(rawNo)
  const doctorId = Number(request.nextUrl.searchParams.get('actor'))
  if (request.nextUrl.searchParams.get('role') !== 'Doctor'
    || ![appointmentId, fileNo, doctorId].every(value => Number.isSafeInteger(value) && value > 0)) {
    return NextResponse.json({ error: 'Only the assigned doctor can open this file.' }, { status: 403 })
  }

  try {
    const found = await sql<{ file_path: string; content_type: string }>`
      SELECT f.file_path, f.content_type
      FROM public.appointment_request_file f
      JOIN public.appointment a ON a.appointment_id = f.appointment_id
      WHERE f.appointment_id = ${appointmentId}::integer
        AND f.file_no = ${fileNo}::smallint
        AND a.doctor_id = ${doctorId}::integer
    `.execute(db)
    const file = found.rows[0]
    if (!file) return NextResponse.json({ error: 'File not found for this doctor.' }, { status: 404 })

    const filename = file.file_path.replace(/^oci:\/\/evidence\//, '')
    if (!/^request-[0-9a-f-]{36}\.(jpg|png|gif|webp|mp4|mov|webm)$/i.test(filename)) {
      return NextResponse.json({ error: 'Invalid file path.' }, { status: 400 })
    }
    const blob = await readEvidence(filename)
    if (!blob) return NextResponse.json({ error: 'File not found in storage.' }, { status: 404 })

    return new Response(blob, {
      headers: {
        'Content-Type': file.content_type,
        'Content-Length': String(blob.size),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('Failed to read a request file', error)
    return NextResponse.json({ error: 'Unable to read the file.' }, { status: 500 })
  }
}
