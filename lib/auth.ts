import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'crypto'
import type { NextRequest, NextResponse } from 'next/server'
import { pool } from '@/lib/db'

// Same format as the seeded app_user rows: pbkdf2_sha256$<iterations>$<salt>$<base64 hash>
const ITERATIONS = 100000
export const SESSION_COOKIE = 'careway_session'
const SESSION_DAYS = 7

export type AppRole = 'patient' | 'doctor' | 'manager' | 'admin'
export type SessionUser = {
  user_id: number
  username: string
  role: AppRole
  patient_id: number | null
  doctor_id: number | null
  name: string
}

export function hashPassword(password: string) {
  const salt = randomBytes(12).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 16)
  const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256').toString('base64')
  return `pbkdf2_sha256$${ITERATIONS}$${salt}$${hash}`
}

export function verifyPassword(password: string, stored: string) {
  const [scheme, iterations, salt, expected] = stored.split('$')
  if (scheme !== 'pbkdf2_sha256' || !iterations || !salt || !expected) return false
  const wanted = Buffer.from(expected, 'base64')
  const actual = pbkdf2Sync(password, salt, Number(iterations), wanted.length, 'sha256')
  return actual.length === wanted.length && timingSafeEqual(actual, wanted)
}

// The session secret comes from AUTH_SECRET, or else from the database credentials,
// which only the server knows.
function secret() {
  const base = process.env.AUTH_SECRET || process.env.DATABASE_URL || process.env.PGPASSWORD
  if (!base) throw new Error('Set AUTH_SECRET to enable sign in')
  return createHash('sha256').update(`careway-session:${base}`).digest()
}

function sign(payload: string) {
  return createHmac('sha256', secret()).update(payload).digest('base64url')
}

export function createSessionToken(userId: number) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + SESSION_DAYS * 86400000 })).toString('base64url')
  return `${payload}.${sign(payload)}`
}

export function readSessionUserId(token: string | undefined) {
  if (!token) return null
  const [payload, signature] = token.split('.')
  if (!payload || !signature) return null
  const expected = Buffer.from(sign(payload))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { uid?: number; exp?: number }
    if (!data.uid || !data.exp || data.exp < Date.now()) return null
    return data.uid
  } catch {
    return null
  }
}

export function setSessionCookie(response: NextResponse, userId: number) {
  response.cookies.set(SESSION_COOKIE, createSessionToken(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  })
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 })
}

// Reads the account again on every call, so a closed account loses access at once.
export async function loadSessionUser(userId: number): Promise<SessionUser | null> {
  const result = await pool.query<SessionUser>(
    `SELECT u.user_id, u.username, u.user_role AS role, u.patient_id, u.doctor_id,
            COALESCE(p.full_name, d.full_name, initcap(split_part(u.username, '@', 1))) AS name
       FROM public.app_user u
       LEFT JOIN public.patient p ON p.patient_id = u.patient_id
       LEFT JOIN public.doctor d ON d.doctor_id = u.doctor_id
      WHERE u.user_id = $1 AND u.is_active`,
    [userId],
  )
  return result.rows[0] ?? null
}

export async function currentUser(request: NextRequest) {
  const userId = readSessionUserId(request.cookies.get(SESSION_COOKIE)?.value)
  return userId ? loadSessionUser(userId) : null
}
