'use client'

import { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  X,
} from 'lucide-react'
import type { QueryMonitorEntry } from '@/lib/query-monitor'

export function QueryMonitor({ enabled }: { enabled: boolean }) {
  const [entries, setEntries] = useState<QueryMonitorEntry[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return

    const source = new EventSource('/api/dev/query-monitor')

    source.onmessage = (message) => {
      try {
        const entry = JSON.parse(message.data) as QueryMonitorEntry
        setEntries((current) => [...current, entry].slice(-3))
      } catch {
        // Ignore malformed monitor events without affecting application behavior.
      }
    }

    return () => source.close()
  }, [enabled])

  useEffect(() => {
    if (!entries.length) return

    const latest = entries[entries.length - 1]
    const timeout = window.setTimeout(() => {
      setEntries((current) => current.filter((entry) => entry.id !== latest.id))
      setExpandedId((current) => (current === latest.id ? null : current))
    }, 15_000)

    return () => window.clearTimeout(timeout)
  }, [entries])

  if (!enabled || !entries.length) return null

  return (
    <div
      className="queryMonitorStack"
      aria-live="polite"
      aria-label="Database query activity"
    >
      {entries.map((entry) => {
        const expanded = expandedId === entry.id
        const failed = entry.level === 'error'

        return (
          <section
            className={`queryMonitorToast ${failed ? 'queryMonitorError' : ''}`}
            key={entry.id}
          >
            <div className="queryMonitorHeading">
              {failed ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
              <strong>{failed ? 'Query failed' : 'Query executed'}</strong>
              <span className="queryMonitorDuration">{entry.durationMs} ms</span>
              <button
                type="button"
                aria-label="Dismiss query log"
                onClick={() =>
                  setEntries((current) =>
                    current.filter((item) => item.id !== entry.id),
                  )
                }
              >
                <X size={16} />
              </button>
            </div>

            <p className="queryMonitorSummary">{entry.summary}</p>

            {failed && entry.error && (
              <p className="queryMonitorErrorText">
                {entry.error.code ? `[${entry.error.code}] ` : ''}
                {entry.error.message}
              </p>
            )}

            <button
              type="button"
              className="queryMonitorExpand"
              aria-expanded={expanded}
              onClick={() =>
                setExpandedId((current) =>
                  current === entry.id ? null : entry.id,
                )
              }
            >
              <Database size={14} />
              SQL and parameters
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {expanded && (
              <div className="queryMonitorDetails">
                <strong>SQL</strong>
                <pre>{entry.sql}</pre>
                <strong>Parameters ({entry.parameters.length})</strong>
                {entry.parameters.length ? (
                  <ol>
                    {entry.parameters.map((value, index) => (
                      <li key={index}>
                        <code>${index + 1}</code>
                        <span>{value}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p>None</p>
                )}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
