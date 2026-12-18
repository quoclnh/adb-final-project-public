import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  request: Request,
  context: { params: Promise<{ recordId: string }> },
) {
  const recordId = Number((await context.params).recordId)
  if (!Number.isInteger(recordId) || recordId < 1) return NextResponse.json({ error: 'Invalid medical record ID' }, { status: 400 })
  const evidenceNo = new URL(request.url).searchParams.get('evidenceNo')
  try {
    const result = await sql`
      SELECT
        medical_record_id,
        log_no,
        evidence_no,
        access_type,
        to_char(accessed_at, 'YYYY-MM-DD HH24:MI:SS') AS accessed_at,
        user_id,
        username,
        user_role
      FROM get_evidence_access_log(
        ${recordId},
        ${evidenceNo == null ? null : Number(evidenceNo)}::INT
      )
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load evidence access log', error)
    return NextResponse.json({ error: 'Unable to load evidence access log' }, { status: 500 })
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ recordId: string }> },
) {
  const recordId = Number((await context.params).recordId)
  if (!Number.isInteger(recordId) || recordId < 1) return NextResponse.json({ error: 'Invalid medical record ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const accessType = String(body.accessType ?? body.access_type ?? '')
  const doctorId = Number(body.doctorId ?? body.doctor_id)
  if ('doctorId' in body || 'doctor_id' in body) {
    if (accessType !== 'viewed' || !Number.isSafeInteger(doctorId) || doctorId < 1) {
      return NextResponse.json({ error: 'A valid doctor and viewed access type are required' }, { status: 400 })
    }
    try {
      const result = await sql<{ log_no: number }>`
        INSERT INTO public.access_log (medical_record_id, access_type, accessed_at, user_id)
        SELECT m.medical_record_id, 'viewed', LOCALTIMESTAMP, u.user_id
        FROM public.medical_record m
        JOIN public.app_user u
          ON u.doctor_id = m.doctor_id
         AND u.user_role = 'doctor'
         AND u.is_active
        WHERE m.medical_record_id = ${recordId}
          AND m.doctor_id = ${doctorId}
        RETURNING log_no
      `.execute(db)
      if (!result.rows.length) {
        return NextResponse.json({ error: 'Medical record not found or not assigned to this doctor' }, { status: 404 })
      }
      return NextResponse.json({ log_no: result.rows[0].log_no }, { status: 201 })
    } catch (error) {
      console.error('Failed to log doctor medical record view', error)
      return NextResponse.json({ error: 'Unable to log medical record view' }, { status: 500 })
    }
  }

  const userId = Number(body.userId ?? body.user_id)
  const evidenceNo = body.evidenceNo ?? body.evidence_no
  if (!accessType || !Number.isInteger(userId)) return NextResponse.json({ error: 'Access type and user ID are required' }, { status: 400 })
  try {
    const result = await sql<{ log_evidence_access: number }>`
      SELECT log_evidence_access(
        ${recordId},
        ${accessType}::VARCHAR,
        ${userId},
        ${evidenceNo == null ? null : Number(evidenceNo)}::INT
      )
    `.execute(db)
    return NextResponse.json({ log_no: result.rows[0]?.log_evidence_access }, { status: 201 })
  } catch (error) {
    console.error('Failed to log evidence access', error)
    return NextResponse.json({ error: 'Unable to log evidence access' }, { status: 400 })
  }
}
