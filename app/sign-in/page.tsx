'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Activity, LogIn, UserPlus } from 'lucide-react'
import './auth.css'

type Mode = 'sign-in' | 'sign-up'

export default function SignInPage() {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>('sign-in')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const switchMode = (next: Mode) => {
    setMode(next)
    setError('')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const value = (name: string) => String(form.get(name) ?? '')
    if (mode === 'sign-up' && value('password') !== value('confirmPassword')) {
      setError('The two passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const response = await fetch(mode === 'sign-in' ? '/api/auth/sign-in' : '/api/auth/sign-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'sign-in'
          ? { username: value('email'), password: value('password') }
          : {
              fullName: value('fullName'),
              identityNumber: value('identityNumber'),
              dateOfBirth: value('dateOfBirth'),
              phone: value('phone'),
              email: value('email'),
              password: value('password'),
            }),
      })
      const data = await response.json().catch(() => ({})) as { error?: string }
      if (!response.ok) throw new Error(data.error || 'Something went wrong.')
      router.replace('/')
      router.refresh()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Something went wrong.')
      setBusy(false)
    }
  }

  return <main className="authPage">
    <section className="authCard" aria-labelledby="authTitle">
      <div className="authBrand"><span><Activity size={24}/></span>Careway</div>
      <div className="authTabs" role="tablist" aria-label="Account">
        <button type="button" role="tab" aria-selected={mode === 'sign-in'} onClick={() => switchMode('sign-in')}>Sign in</button>
        <button type="button" role="tab" aria-selected={mode === 'sign-up'} onClick={() => switchMode('sign-up')}>Sign up</button>
      </div>
      <h1 id="authTitle">{mode === 'sign-in' ? 'Welcome back' : 'Create a patient account'}</h1>
      <p className="authLead">{mode === 'sign-in'
        ? 'Sign in to open the workspace of your role.'
        : 'Doctor, manager and admin accounts are created by the clinic.'}</p>
      <form key={mode} onSubmit={submit} className="authForm">
        {mode === 'sign-up' && <>
          <label>Full name<input name="fullName" autoComplete="name" required maxLength={255}/></label>
          <div className="authRow">
            <label>Identity number<input name="identityNumber" required minLength={6} maxLength={20} placeholder="ID card or ARC number"/></label>
            <label>Date of birth<input name="dateOfBirth" type="date" required/></label>
          </div>
          <label>Phone (optional)<input name="phone" type="tel" autoComplete="tel" maxLength={30}/></label>
        </>}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={255}/></label>
        <label>Password<input name="password" type="password" required minLength={mode === 'sign-up' ? 8 : 1}
          autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}/></label>
        {mode === 'sign-up' &&
          <label>Confirm password<input name="confirmPassword" type="password" required minLength={8} autoComplete="new-password"/></label>}
        {error && <p role="alert" className="authError">{error}</p>}
        <button type="submit" className="authSubmit" disabled={busy}>
          {mode === 'sign-in' ? <LogIn size={18}/> : <UserPlus size={18}/>}
          {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
        </button>
      </form>
      <Link href="/" className="authBack">Continue to the demo workspace without signing in</Link>
    </section>
  </main>
}
