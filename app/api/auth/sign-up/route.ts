import { NextRequest, NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { hashPassword, loadSessionUser, setSessionCookie } from '@/lib/auth'

type SignUpBody = {
  fullName?: unknown
  identityNumber?: unknown
  dateOfBirth?: unknown
  phone?: unknown
  email?: unknown
  password?: unknown
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''

// Sign up creates a patient and the patient's account. Doctor, manager and admin
// accounts are created by the system, never by sign up.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as SignUpBody | null
  const fullName = text(body?.fullName)
  const identityNumber = text(body?.identityNumber).toUpperCase()
  const dateOfBirth = text(body?.dateOfBirth)
  const phone = text(body?.phone)
  const email = text(body?.email).toLowerCase()
  const password = typeof body?.password === 'string' ? body.password : ''

  const missing = [
    !fullName && 'Full name',
    !identityNumber && 'Identity number',
    !dateOfBirth && 'Date of birth',
    !email && 'Email',
    !password && 'Password',
  ].filter(Boolean)
  if (missing.length) {
    return NextResponse.json({ error: `Fill in: ${missing.join(', ')}.` }, { status: 400 })
  }
  if (fullName.length > 255) return NextResponse.json({ error: 'Full name is too long.' }, { status: 400 })
  if (!/^[A-Z0-9]{6,20}$/.test(identityNumber)) {
    return NextResponse.json({ error: 'Identity number must be 6 to 20 letters or digits.' }, { status: 400 })
  }
  const birth = new Date(`${dateOfBirth}T00:00:00`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || Number.isNaN(birth.getTime()) || birth > new Date() || birth.getFullYear() < 1900) {
    return NextResponse.json({ error: 'Date of birth must be a past date.' }, { status: 400 })
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    return NextResponse.json({ error: 'Enter a valid email.' }, { status: 400 })
  }
  if (phone && !/^[0-9+\s]{6,30}$/.test(phone)) {
    return NextResponse.json({ error: 'Phone may hold only digits, spaces and +.' }, { status: 400 })
  }
  if (password.length < 8) {
    return NextResponse.json({ error: 'Password must have at least 8 characters.' }, { status: 400 })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const taken = await client.query(
      `SELECT
         EXISTS (SELECT 1 FROM public.app_user WHERE lower(username) = $1) AS email_taken,
         EXISTS (SELECT 1 FROM public.patient WHERE upper(identity_number) = $2) AS identity_taken`,
      [email, identityNumber],
    )
    if (taken.rows[0].email_taken) {
      await client.query('ROLLBACK')
      return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 })
    }
    if (taken.rows[0].identity_taken) {
      await client.query('ROLLBACK')
      return NextResponse.json({ error: 'This identity number is already registered.' }, { status: 409 })
    }
    const patient = await client.query<{ patient_id: number }>(
      `INSERT INTO public.patient (full_name, identity_number, date_of_birth, contact_phone, contact_email)
       VALUES ($1, $2, $3, $4, $5) RETURNING patient_id`,
      [fullName, identityNumber, dateOfBirth, phone || null, email],
    )
    const account = await client.query<{ user_id: number }>(
      `INSERT INTO public.app_user (username, password_hash, user_role, patient_id)
       VALUES ($1, $2, 'patient', $3) RETURNING user_id`,
      [email, hashPassword(password), patient.rows[0].patient_id],
    )
    await client.query('COMMIT')
    const user = await loadSessionUser(account.rows[0].user_id)
    const response = NextResponse.json({ user }, { status: 201 })
    setSessionCookie(response, account.rows[0].user_id)
    return response
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    if ((error as { code?: string }).code === '23505') {
      return NextResponse.json({ error: 'This email or identity number is already registered.' }, { status: 409 })
    }
    console.error('Sign up failed', error)
    return NextResponse.json({ error: 'Unable to create the account right now.' }, { status: 500 })
  } finally {
    client.release()
  }
}
