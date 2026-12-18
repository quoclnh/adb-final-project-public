import { NextResponse } from 'next/server'
import { sql } from 'kysely'
import { db } from '@/lib/db'

// Demo clock: 1 real second = 1 demo minute by default.
// POST body: { action: 'start' | 'pause' | 'resume' | 'jump' | 'speed', time?: 'HH:MM', speed?: number }
async function clock() {
  const r = await sql<{ now: string; running: boolean; speed: string; start: string; end: string }>`
    SELECT to_char(demo.now(), 'YYYY-MM-DD HH24:MI:SS') AS now, running, speed::text,
           to_char(sim_start, 'HH24:MI') AS start, to_char(sim_end, 'HH24:MI') AS end
    FROM demo.clock WHERE id = 1`.execute(db)
  return r.rows[0] ?? null
}

export async function GET() {
  try {
    return NextResponse.json(await clock())
  } catch (error) {
    console.error('Failed to read demo clock', error)
    return NextResponse.json({ error: 'Demo clock not installed' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  try {
    switch (body.action) {
      case 'start': await sql`SELECT demo.start()`.execute(db); break
      case 'pause': await sql`SELECT demo.pause()`.execute(db); break
      case 'resume': await sql`SELECT demo.resume()`.execute(db); break
      case 'jump':
        if (!/^\d{1,2}:\d{2}$/.test(body.time ?? '')) return NextResponse.json({ error: 'time must be HH:MM' }, { status: 400 })
        await sql`SELECT demo.jump(${body.time}::time)`.execute(db); break
      case 'speed': {
        const s = Number(body.speed)
        if (!(s > 0 && s <= 600)) return NextResponse.json({ error: 'speed must be 1 to 600' }, { status: 400 })
        await sql`SELECT demo.set_speed(${s}::numeric)`.execute(db); break
      }
      default: return NextResponse.json({ error: 'unknown action' }, { status: 400 })
    }
    return NextResponse.json(await clock())
  } catch (error) {
    console.error('Failed to change demo clock', error)
    return NextResponse.json({ error: 'Unable to change demo clock' }, { status: 500 })
  }
}
