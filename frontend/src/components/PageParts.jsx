import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BUTTON } from '../utils/ui'

export function PageHeading({ icon, eyebrow, title, children, actions }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1 min-w-0">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit text-[10px] font-mono uppercase tracking-wider">
          <span aria-hidden="true" className="material-symbols-outlined text-[13px]">{icon}</span>
          {eyebrow}
        </div>
        <h1 className="font-headline-lg text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight break-words">{title}</h1>
        {children && <p className="text-sm text-on-surface-variant max-w-2xl">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Shown to visitors. After signing in they come back to the page they wanted. */
export function SignInPrompt({ children }) {
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant/40 text-center flex flex-col items-center gap-4">
      <p className="text-sm text-on-surface max-w-md">{children}</p>
      <button
        type="button"
        onClick={() => navigate('/login', { state: { from: location.pathname + location.search } })}
        className={BUTTON.primary}
      >
        Sign in
      </button>
    </div>
  )
}

export function Loading({ children }) {
  return (
    <div role="status" className="p-6 rounded-xl bg-surface-container flex items-center gap-2 text-sm text-on-surface-variant">
      <div className="spinner w-4 h-4" />
      <span>{children}</span>
    </div>
  )
}

export function ErrorNote({ children, onRetry }) {
  return (
    <div role="alert" className="p-4 rounded-xl bg-red-500/10 border border-red-400/30 text-sm text-error flex flex-wrap items-center justify-between gap-3">
      <span>{children}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className={BUTTON.quiet}>Try again</button>
      )}
    </div>
  )
}
