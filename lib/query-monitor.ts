import { EventEmitter } from 'node:events'

export type QueryMonitorEntry = {
  id: string
  level: 'query' | 'error'
  sql: string
  parameters: string[]
  durationMs: number
  summary: string
  error?: {
    message: string
    code?: string
  }
}

type MonitorState = {
  emitter: EventEmitter
  sequence: number
  entries: QueryMonitorEntry[]
}

declare global {
  // Preserve the event bus across Next.js development hot reloads.
  // eslint-disable-next-line no-var
  var __carewayQueryMonitor: MonitorState | undefined
}

function getState(): MonitorState {
  if (!globalThis.__carewayQueryMonitor) {
    globalThis.__carewayQueryMonitor = {
      emitter: new EventEmitter(),
      sequence: 0,
      entries: [],
    }
    globalThis.__carewayQueryMonitor.emitter.setMaxListeners(100)
  }

  return globalThis.__carewayQueryMonitor
}

function formatParameter(value: unknown): string {
  if (value === null) return 'NULL'
  if (value === undefined) return 'undefined'
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'bigint') return value.toString()
  if (Buffer.isBuffer(value)) return `<Buffer ${value.length} bytes>`

  if (typeof value === 'string') return value

  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, (_key, item) =>
        typeof item === 'bigint' ? item.toString() : item,
      )
    } catch {
      return '[Unserializable object]'
    }
  }

  return String(value)
}

function getQueryLabel(sql: string): string {
  const operation =
    sql.match(/\b(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP|TRUNCATE|CALL|DO)\b/i)?.[1]?.toUpperCase() ??
    'QUERY'
  const table = sql.match(/\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\s+([\w."[\]]+)/i)?.[1]

  return table ? `${operation} · ${table}` : operation
}

export function publishQueryLog(input: {
  level: 'query' | 'error'
  sql: string
  parameters: readonly unknown[]
  durationMs: number
  error?: unknown
}) {
  if (/\bdemo\.clock\b/i.test(input.sql.replace(/["`]/g, ''))) {
    return
  }

  const state = getState()
  const dbError = input.error as
    | { message?: unknown; code?: unknown }
    | undefined
  const message =
    dbError && typeof dbError.message === 'string'
      ? dbError.message
      : String(input.error ?? '')
  const code =
    dbError && typeof dbError.code === 'string' ? dbError.code : undefined

  const entry: QueryMonitorEntry = {
    id: `${Date.now()}-${++state.sequence}`,
    level: input.level,
    sql: input.sql,
    parameters: input.parameters.map(formatParameter),
    durationMs: Math.round(input.durationMs * 100) / 100,
    summary: `${getQueryLabel(input.sql)} · ${Math.round(input.durationMs)} ms · ${
      input.level === 'query' ? 'succeeded' : 'failed'
    }`,
    ...(input.level === 'error'
      ? { error: { message, ...(code ? { code } : {}) } }
      : {}),
  }

  state.entries.push(entry)
  if (state.entries.length > 500) state.entries.shift()
  state.emitter.emit('query', entry)
}

export function subscribeToQueryLogs(
  listener: (entry: QueryMonitorEntry) => void,
) {
  const emitter = getState().emitter
  emitter.on('query', listener)

  return () => emitter.off('query', listener)
}

export function getRecentQueryLogs(limit = 500) {
  return getState().entries.slice(-limit)
}

export function clearQueryLogs() {
  const state = getState()
  state.entries = []
  state.emitter.emit('clear')
}

export function subscribeToQueryLogClears(listener: () => void) {
  const emitter = getState().emitter
  emitter.on('clear', listener)

  return () => emitter.off('clear', listener)
}
