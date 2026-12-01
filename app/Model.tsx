'use client'
import { useEffect, useState } from 'react'
import tables from './model.json'

export function Model() {
  const [key, S] = useState('patient'), [query, Q] = useState(''), [page, P] = useState(0), [records, R] = useState<string[][]>([]), [detail, D] = useState<string[] | null>(null), [status, T] = useState('Loading…')
  const t = tables.find(t => t.name === key)!
  useEffect(() => {
    const ctrl = new AbortController();
    R([]);
    T('Loading…');
    fetch((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/model/' + key + '.json', {signal: ctrl.signal}).then(r => {
      if (!r.ok) throw Error();
      return r.json()
    }).then(rows => {
      R(key === 'medical_record' ? rows.map((r: string[]) => r[6] === 't' ? r.map((v, i) => [2, 3, 7].includes(i) ? 'Restricted' : v) : r) : rows);
      T('')
    }).catch(() => {
      if (!ctrl.signal.aborted) T('Unable to load this table.')
    });
    return () => ctrl.abort()
  }, [key])
  const filtered = query.trim() ? records.filter(r => r.some(c => String(c).toLowerCase().includes(query.toLowerCase().trim()))) : records
  return <section className="panel model">
    <div className="panelTitle"><h2>Healthcare data model</h2><a
      href={(process.env.NEXT_PUBLIC_BASE_PATH || '') + '/model/healthcare.svg'} target="_blank" rel="noreferrer">Open
      full ER diagram</a></div>
    <p>Browse the project’s 24 tables and their synthetic sample records. Select a row to inspect every field.</p>
    <div className="modelControls form"><label>Table<select value={key} onChange={e => {
      S(e.target.value);
      Q('');
      P(0);
      D(null)
    }}>{tables.map(t => <option key={t.name}>{t.name}</option>)}</select></label><label>Search this table<input
      value={query} onChange={e => {
      Q(e.target.value);
      P(0);
      D(null)
    }}/></label></div>
    <p>{status || filtered.length + ' matching records'}</p>
    <div className="gridScroll">
      <table>
        <thead>
        <tr>
          <th>Details</th>
          {t.columns.map(k => <th key={k}>{k}</th>)}</tr>
        </thead>
        <tbody>{filtered.slice(page * 15, page * 15 + 15).map((row, i) => <tr key={i}>
          <td>
            <button onClick={() => D(row)}>Inspect</button>
          </td>
          {row.map((v, j) => <td key={j}>{v ? String(v).slice(0, 65) : '—'}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <div className="modelPager">
      <button disabled={!page} onClick={() => P(page - 1)}>Previous</button>
      <span>Page {page + 1} of {Math.max(1, Math.ceil(filtered.length / 15))}</span>
      <button disabled={(page + 1) * 15 >= filtered.length} onClick={() => P(page + 1)}>Next</button>
    </div>
    {detail && <div className="overlay">
        <section className="dialog" role="dialog" aria-label="Record details">
            <button className="close" aria-label="Close" onClick={() => D(null)}>×</button>
            <h2>{key}</h2>
            <dl>{t.columns.map((c, i) => <div key={c}>
              <dt>{c}</dt>
              <dd>{detail[i] || '—'}</dd>
            </div>)}</dl>
        </section>
    </div>}</section>
}
