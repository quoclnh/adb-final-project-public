import { NextResponse } from 'next/server'
import { readEvidence } from '@/lib/evidence-storage'

const MIME_TYPES: Record<string, string> = {
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  png: 'image/png',
  webm: 'video/webm',
  webp: 'image/webp',
}

const FILENAME_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|jpeg|png|gif|webp|mp4|mov|webm)$/i

export async function GET(
  request: Request,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename } = await context.params
  if (!FILENAME_PATTERN.test(filename)) {
    return NextResponse.json({ error: 'Invalid evidence filename.' }, { status: 400 })
  }

  try {
    const evidence = await readEvidence(filename)
    if (!evidence) return NextResponse.json({ error: 'Evidence not found.' }, { status: 404 })

    const headers = new Headers({
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store',
      'Content-Length': String(evidence.size),
      'Content-Type': MIME_TYPES[filename.split('.').pop()!.toLowerCase()],
      'X-Content-Type-Options': 'nosniff',
    })
    const range = request.headers.get('range')
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (!match) return new Response(null, { status: 416, headers })
      const start = match[1] ? Number(match[1]) : 0
      const end = match[2] ? Math.min(Number(match[2]), evidence.size - 1) : evidence.size - 1
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= evidence.size) {
        headers.set('Content-Range', `bytes */${evidence.size}`)
        return new Response(null, { status: 416, headers })
      }

      headers.set('Content-Length', String(end - start + 1))
      headers.set('Content-Range', `bytes ${start}-${end}/${evidence.size}`)
      return new Response(evidence.slice(start, end + 1), { status: 206, headers })
    }

    return new Response(evidence, { headers })
  } catch (error) {
    console.error('Failed to read consultation evidence', error instanceof Error ? error.message : 'Unknown storage error')
    return NextResponse.json({ error: 'Evidence storage is unavailable.' }, { status: 503 })
  }
}
