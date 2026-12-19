import { subscribeToQueryLogs } from '@/lib/query-monitor'

export const GET = (request: Request) => {
  if (process.env.NODE_ENV !== 'development') {
    return new Response('Not found', { status: 404 })
  }

  const encoder = new TextEncoder()
  let unsubscribe = () => {}
  let heartbeat: ReturnType<typeof setInterval> | undefined

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (entry: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(entry)}\n\n`),
          )
        } catch {
          // The client may have disconnected.
        }
      }

      unsubscribe = subscribeToQueryLogs(send)
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': keep-alive\n\n'))
        } catch {
          // The client may have disconnected.
        }
      }, 20_000)

      request.signal.addEventListener(
        'abort',
        () => {
          unsubscribe()
          if (heartbeat) clearInterval(heartbeat)
          try {
            controller.close()
          } catch {
            // The stream may already be closed.
          }
        },
        { once: true },
      )
    },
    cancel() {
      unsubscribe()
      if (heartbeat) clearInterval(heartbeat)
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
