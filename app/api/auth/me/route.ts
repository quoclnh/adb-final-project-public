import { NextRequest, NextResponse } from 'next/server'
import { loadSessionUser, readSessionUserId, SESSION_COOKIE } from '@/lib/auth'

export async function GET(request: NextRequest) {
  // Read the cookie outside try, so Next knows this route is dynamic.
  const token = request.cookies.get(SESSION_COOKIE)?.value
  let user = null
  try {
    const userId = readSessionUserId(token)
    user = userId ? await loadSessionUser(userId) : null
  } catch (error) {
    console.error('Unable to read session', error)
  }
  return NextResponse.json({ user }, { headers: { 'Cache-Control': 'no-store' } })
}
