import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

export async function GET(
  _request: Request,
  context: { params: Promise<{ recordId: string }> },
) {
  const id = Number((await context.params).recordId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid medical record ID' }, { status: 400 })
  try {
    const result = await sql`
      SELECT
        medical_record_id,
        evidence_no,
        evidence_type,
        file_path,
        file_size,
        file_hash,
        to_char(recorded_at, 'YYYY-MM-DD HH24:MI:SS') AS recorded_at,
        to_char(stored_at, 'YYYY-MM-DD HH24:MI:SS') AS stored_at,
        retention_end_date
      FROM get_record_evidence(${id})
    `.execute(db)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error('Failed to load record evidence', error)
    return NextResponse.json({ error: 'Unable to load record evidence' }, { status: 500 })
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ recordId: string }> },
) {
  const id = Number((await context.params).recordId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid medical record ID' }, { status: 400 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const type = String(body.evidenceType ?? body.evidence_type ?? '')
  const path = String(body.filePath ?? body.file_path ?? '')
  const size = Number(body.fileSize ?? body.file_size)
  const hash = String(body.fileHash ?? body.file_hash ?? '')
  const recorded = String(body.recordedAt ?? body.recorded_at ?? '')
  const stored = String(body.storedAt ?? body.stored_at ?? '')
  if (!type || !path || !Number.isFinite(size) || !/^[a-fA-F0-9]{64}$/.test(hash) || !recorded || !stored) {
    return NextResponse.json({ error: 'Evidence fields are incomplete or invalid' }, { status: 400 })
  }
  try {
    const result = await sql<{ add_record_evidence: number }>`
      SELECT add_record_evidence(
        ${id},
        ${type}::VARCHAR,
        ${path}::TEXT,
        ${size},
        ${hash}::CHAR(64),
        ${recorded}::TIMESTAMP,
        ${stored}::TIMESTAMP
      )
    `.execute(db)
    return NextResponse.json({ evidence_no: result.rows[0]?.add_record_evidence }, { status: 201 })
  } catch (error) {
    console.error('Failed to add record evidence', error)
    return NextResponse.json({ error: 'Unable to add record evidence' }, { status: 400 })
  }
}
