'use client'
import { useEffect, useState } from 'react'

type Clock = { now: string; running: boolean; speed: string; start: string; end: string }

// Small floating demo clock at the bottom right of every page.
export default function DemoControl() {
  const [clock, setClock] = useState<Clock | null>(null)
  const [open, setOpen] = useState(false)
  const [jump, setJump] = useState('14:20')

  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/demo/clock', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null)).then(c => { if (alive) setClock(c) }).catch(() => {})
    load()
    const t = setInterval(load, 1000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  if (!clock) return null
  const act = (body: object) => fetch('/api/demo/clock', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then(r => r.json()).then(setClock)

  const btn: React.CSSProperties = { border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', fontSize: 12 }
  return (
    <div style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: 16, zIndex: 5000, background: '#0f172a', color: '#fff',
      borderRadius: 12, padding: '8px 12px', boxShadow: '0 6px 20px rgba(0,0,0,.25)', fontSize: 13, minWidth: 180 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} onClick={() => setOpen(!open)}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: clock.running ? '#22c55e' : '#f59e0b' }} />
        <b style={{ fontVariantNumeric: 'tabular-nums', fontSize: 16 }}>{clock.now.slice(11, 16)}</b>
        <span style={{ opacity: .7 }}>{clock.now.slice(0, 10)}</span>
        <span style={{ marginLeft: 'auto', opacity: .7 }}>{open ? '▾' : '▴'}</span>
      </div>
      {open && (
        <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button style={btn} onClick={() => act({ action: 'start' })}>Start {clock.start}</button>
          {clock.running
            ? <button style={btn} onClick={() => act({ action: 'pause' })}>Pause</button>
            : <button style={btn} onClick={() => act({ action: 'resume' })}>Resume</button>}
          <input value={jump} onChange={e => setJump(e.target.value)} style={{ width: 56, fontSize: 12, borderRadius: 6, border: 'none', padding: 4 }} />
          <button style={btn} onClick={() => act({ action: 'jump', time: jump })}>Go</button>
          <select value={Number(clock.speed)} onChange={e => act({ action: 'speed', speed: Number(e.target.value) })} style={{ fontSize: 12, borderRadius: 6 }}>
            <option value={1}>real time</option><option value={60}>1 s = 1 min</option><option value={300}>1 s = 5 min</option>
          </select>
          <a href="/demo" style={{ color: '#93c5fd', fontSize: 12, alignSelf: 'center' }}>Live map</a>
        </div>
      )}
    </div>
  )
}
