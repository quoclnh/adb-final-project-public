import { getRecentQueryLogs, subscribeToQueryLogs } from '@/lib/query-monitor'

export const GET = (request: Request) => {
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

      // Send retained history first, then stream new queries.
      for (const entry of getRecentQueryLogs()) send(entry)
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
