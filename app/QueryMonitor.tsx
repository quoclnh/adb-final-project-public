'use client'

import { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  LoaderCircle,
  MessageSquare,
  Trash2,
  X,
} from 'lucide-react'
import type { QueryMonitorEntry } from '@/lib/query-monitor'

export function QueryMonitor() {
  const [entries, setEntries] = useState<QueryMonitorEntry[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const [clearError, setClearError] = useState('')

  useEffect(() => {
    const source = new EventSource('/api/dev/query-monitor')
    source.addEventListener('clear', () => {
      setEntries([])
      setSelectedId(null)
    })
    source.onmessage = (message) => {
      try {
        const entry = JSON.parse(message.data) as QueryMonitorEntry
        setEntries((current) => {
          if (current.some((item) => item.id === entry.id)) return current
          return [...current, entry].slice(-500)
        })
      } catch {
        // Ignore malformed monitor events.
      }
    }

    return () => source.close()
  }, [])

  const selected = entries.find((entry) => entry.id === selectedId) ?? null

  async function clearHistory() {
    setClearing(true)
    setClearError('')
    try {
      const response = await fetch('/api/dev/query-monitor', { method: 'DELETE' })
      if (!response.ok) throw new Error('Unable to clear query history.')
      setEntries([])
      setSelectedId(null)
    } catch (cause) {
      setClearError(cause instanceof Error ? cause.message : 'Unable to clear query history.')
    } finally {
      setClearing(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="queryMonitorLauncher"
        aria-label="Open database query history"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        {isOpen ? <X size={21} /> : <Database size={21} />}
        {entries.length > 0 && (
          <span className="queryMonitorCount">{entries.length > 99 ? '99+' : entries.length}</span>
        )}
      </button>

      {isOpen && (
        <section className="queryMonitorPanel" aria-label="Database query monitor">
          <header className="queryMonitorPanelHeader">
            <div>
              <strong>Database activity</strong>
              <span>{entries.length} queries captured · development</span>
            </div>
            <button type="button" aria-label="Close query monitor" onClick={() => setIsOpen(false)}>
              <X size={18} />
            </button>
          </header>

          <div className="queryMonitorBody">
            <div className="queryMonitorHistory">
              <div className="queryMonitorSectionLabel">
                <span>QUERY HISTORY</span>
                <button
                  type="button"
                  className="clearButton"
                  aria-label="Clear query history"
                  title="Clear query history"
                  disabled={clearing || entries.length === 0}
                  onClick={() => void clearHistory()}
                >
                  {clearing
                    ? <LoaderCircle size={17} className="queryMonitorSpinner" aria-hidden="true"/>
                    : <Trash2 size={17} aria-hidden="true"/>}
                </button>
              </div>
              {clearError && <p className="queryMonitorClearError" role="alert">{clearError}</p>}
              {entries.length === 0 ? (
                <div className="queryMonitorEmpty">
                  <MessageSquare size={24} />
                  <span>No queries captured yet.</span>
                </div>
              ) : (
                [...entries].reverse().map((entry) => {
                  const failed = entry.level === 'error'
                  const active = entry.id === selectedId
                  return (
                    <button
                      type="button"
                      key={entry.id}
                      className={`queryMonitorHistoryItem ${active ? 'active' : ''}`}
                      onClick={() => setSelectedId(entry.id)}
                    >
                      {failed ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
                      <span className="queryMonitorHistoryText">
                        <strong>{entry.summary.split(' · ')[0]}</strong>
                        <small>{entry.summary.split(' · ').slice(1).join(' · ')}</small>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  )
                })
              )}
            </div>

            <div className="queryMonitorDetail">
              {selected ? (
                <>
                  <div className="queryMonitorDetailTitle">
                    <div>
                      <strong>{selected.level === 'error' ? 'Query failed' : 'Query details'}</strong>
                      <span>{new Date(Number(selected.id.split('-')[0])).toLocaleTimeString()}</span>
                    </div>
                    <span className={`queryMonitorStatus ${selected.level}`}>
                      {selected.level === 'error' ? 'FAILED' : 'SUCCESS'}
                    </span>
                  </div>

                  <div className="queryMonitorMetric">
                    <span>Execution time</span>
                    <strong>{selected.durationMs} ms</strong>
                  </div>

                  {selected.error && (
                    <div className="queryMonitorErrorText">
                      {selected.error.code ? `[${selected.error.code}] ` : ''}
                      {selected.error.message}
                    </div>
                  )}

                  <div className="queryMonitorCodeLabel">SQL QUERY</div>
                  <pre>{selected.sql}</pre>

                  <div className="queryMonitorCodeLabel">
                    PARAMETERS ({selected.parameters.length})
                  </div>
                  {selected.parameters.length ? (
                    <ol className="queryMonitorParameters">
                      {selected.parameters.map((value, index) => (
                        <li key={index}>
                          <code>${index + 1}</code>
                          <span>{value}</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="queryMonitorNoParams">No parameters</p>
                  )}
                </>
              ) : (
                <div className="queryMonitorEmpty queryMonitorSelectHint">
                  <ChevronDown size={22} />
                  <span>Select a query to inspect its SQL and parameters.</span>
                </div>
              )}
            </div>
          </div>
          <footer className="queryMonitorPanelFooter">
            History is kept in memory while the server process is running.
          </footer>
        </section>
      )}
    </>
  )
}
