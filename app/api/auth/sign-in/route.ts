import { NextRequest, NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { loadSessionUser, setSessionCookie, verifyPassword } from '@/lib/auth'

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { username?: unknown; password?: unknown } | null
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!username || !password) {
    return NextResponse.json({ error: 'Enter your email and password.' }, { status: 400 })
  }
  try {
    const result = await pool.query<{ user_id: number; password_hash: string; is_active: boolean }>(
      'SELECT user_id, password_hash, is_active FROM public.app_user WHERE lower(username) = $1',
      [username],
    )
    const account = result.rows[0]
    // One message for every failure, so the page does not reveal which emails exist.
    if (!account || !verifyPassword(password, account.password_hash)) {
      return NextResponse.json({ error: 'Email or password is incorrect.' }, { status: 401 })
    }
    if (!account.is_active) {
      return NextResponse.json({ error: 'This account is closed.' }, { status: 403 })
    }
    const user = await loadSessionUser(account.user_id)
    const response = NextResponse.json({ user })
    setSessionCookie(response, account.user_id)
    return response
  } catch (error) {
    console.error('Sign in failed', error)
    return NextResponse.json({ error: 'Unable to sign in right now.' }, { status: 500 })
  }
}
