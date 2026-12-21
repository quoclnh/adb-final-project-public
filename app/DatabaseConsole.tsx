'use client'

import { useEffect, useState } from 'react'
import './database-console.css'

type RoutineParameter = {
  name: string | null
  type: string
  optional: boolean
}

type Routine = {
  id: string
  schema_name: string
  name: string
  signature: string
  volatility: 'i' | 's' | 'v'
  returns_rows: boolean
  parameters: RoutineParameter[]
}

type QueryResult = {
  columns: string[]
  rows: Record<string, unknown>[]
  rowCount: number
  truncated: boolean
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Database request failed')
  return data as T
}

function displayValue(value: unknown) {
  if (value === null) return 'NULL'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export function DatabaseConsole({ role }: { role: string }) {
  const [functions, setFunctions] = useState<Routine[]>([])
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<'sql' | 'function'>('function')
  const [query, setQuery] = useState('')
  const [functionId, setFunctionId] = useState('')
  const [values, setValues] = useState<string[]>([])
  const [result, setResult] = useState<QueryResult | null>(null)
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)

  useEffect(() => {
    let active = true
    requestJson<{ functions: Routine[] }>(
      `/api/database?role=${encodeURIComponent(role)}`,
    )
      .then(({ functions: available }) => {
        if (active) {
          setFunctions(available)
          setFunctionId(available[0]?.id || '')
        }
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load functions')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [role])

  const selectedFunction = functions.find((item) => item.id === functionId)

  async function run() {
    setRunning(true)
    setError('')
    setResult(null)
    try {
      let args: unknown[] | undefined
      if (mode === 'function') {
        if (!selectedFunction) throw new Error('Choose a database function')
        let lastValue = -1
        values.forEach((value, index) => {
          if (value.trim()) lastValue = index
        })
        const requiredCount = selectedFunction.parameters.filter((item) => !item.optional).length
        if (lastValue + 1 < requiredCount) {
          throw new Error('Enter a JSON value for each required parameter. Use null for SQL NULL.')
        }
        args = values.slice(0, lastValue + 1).map((value, index) => {
          if (!value.trim()) return null
          try {
            return JSON.parse(value)
          } catch {
            throw new Error(`Parameter ${index + 1} must be a JSON value (for example: 42, "text", or null)`)
          }
        })
      }

      const response = await requestJson<QueryResult>('/api/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role,
          mode,
          ...(mode === 'sql' ? { query } : { functionId, args }),
        }),
      })
      setResult(response)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Database query failed')
    } finally {
      setRunning(false)
    }
  }

  return (
    <section className="panel databaseConsole">
      <div className="panelTitle">
        <h2>Database query</h2>
      </div>
      <p className="databaseHint">
        Run read-only SQL or call a pre-created public database function. Results are limited to 200 rows; queries have a 10-second timeout.
      </p>
      <div className="databaseMode" role="tablist" aria-label="Database query mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'function'}
          className={mode === 'function' ? 'selected' : ''}
          onClick={() => {
            setMode('function')
            setError('')
            setResult(null)
          }}
        >
          Database function
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'sql'}
          className={mode === 'sql' ? 'selected' : ''}
          onClick={() => {
            setMode('sql')
            setError('')
            setResult(null)
          }}
        >
          Raw SQL
        </button>
      </div>

      {mode === 'sql' ? (
        <label className="databaseField">
          SQL query
          <textarea
            aria-label="SQL query"
            className="databaseSqlInput"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={'SELECT * FROM public.patient LIMIT 20;'}
            spellCheck={false}
          />
          <small>Only SELECT and WITH statements are accepted; use database functions for writes.</small>
        </label>
      ) : (
        <div className="databaseFunctionForm">
          <label className="databaseField">
            Function
            <select
              value={functionId}
              onChange={(event) => {
                setFunctionId(event.target.value)
                setValues([])
                setResult(null)
                setError('')
              }}
              disabled={loading || !functions.length}
            >
              {functions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.schema_name}.{item.name}({item.signature})
                </option>
              ))}
            </select>
          </label>
          {selectedFunction?.parameters.map((parameter, index) => (
            <label className="databaseField" key={`${parameter.name}-${index}`}>
              {parameter.name || `Parameter ${index + 1}`} · {parameter.type}
              {parameter.optional ? ' · optional' : ''}
              <input
                value={values[index] || ''}
                onChange={(event) => {
                  const nextValues = [...values]
                  nextValues[index] = event.target.value
                  setValues(nextValues)
                }}
                placeholder={parameter.optional ? 'Leave blank to use the database default' : 'JSON value; use null for SQL NULL'}
              />
            </label>
          ))}
          {selectedFunction?.volatility === 'v' && (
            <small className="databaseWarning">This function may change database data.</small>
          )}
          {loading && <p role="status">Loading database functions…</p>}
          {!loading && !functions.length && !error && <p>No public database functions are available.</p>}
          <small>
            Enter values as JSON (for example, <code>42</code>, <code>&quot;text&quot;</code>, or <code>null</code>). Leave optional trailing parameters blank to use their defaults.
          </small>
        </div>
      )}

      <button
        type="button"
        className="primary"
        disabled={running || (mode === 'sql' ? !query.trim() : !selectedFunction)}
        onClick={run}
      >
        {running ? 'Running…' : mode === 'sql' ? 'Run query' : 'Run function'}
      </button>
      {error && <p className="databaseError" role="alert">{error}</p>}

      {result && (
        <div className="databaseResults">
          <p role="status">
            {result.truncated
              ? 'More than 200 rows returned (showing the first 200)'
              : `${result.rowCount} row${result.rowCount === 1 ? '' : 's'} returned`}
          </p>
          {result.columns.length > 0 && (
            <div className="databaseResultScroll">
              <table>
                <thead>
                  <tr>{result.columns.map((column) => <th key={column}>{column}</th>)}</tr>
                </thead>
                <tbody>
                  {result.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {result.columns.map((column) => (
                        <td key={column}>{displayValue(row[column])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
