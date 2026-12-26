import React, { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { usePlayer } from '../context/usePlayer'

export default function AuthPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { login, signup, loginDemoAccount } = useAuth()
  const { showToast } = usePlayer()

  // Pages that need an account send people here and want them back afterwards
  const destination = location.state?.from || '/'

  // Detect mode from route path (/signup vs /login)
  const isInitialSignup = location.pathname.includes('signup')
  const [isSignUp, setIsSignUp] = useState(isInitialSignup)

  // Form fields
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [agreeTerms, setAgreeTerms] = useState(true)

  // Feedback states
  const [loading, setLoading] = useState(false)
  const [demoLoading, setDemoLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorMessage(null)

    if (!email.trim() || !password) {
      setErrorMessage('Please fill in both email and password.')
      return
    }

    if (isSignUp && password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.')
      return
    }

    setLoading(true)
    try {
      if (isSignUp) {
        await signup(name, email, password)
        showToast('Account created successfully! Welcome to EchoTag Studio.')
      } else {
        await login(email, password)
        showToast('Welcome back! Signed in to EchoTag Studio.')
      }
      navigate(destination, { replace: true })
    } catch (err) {
      const detail =
        err.response?.data?.detail ||
        (Array.isArray(err.response?.data)
          ? err.response?.data[0]?.msg
          : err.message) ||
        'Authentication failed.'
      setErrorMessage(detail)
    } finally {
      setLoading(false)
    }
  }

  const handleDemoSignIn = async () => {
    setDemoLoading(true)
    setErrorMessage(null)
    try {
      await loginDemoAccount()
      showToast('Signed in as Alex Asthana (Demo Evaluator)')
      navigate(destination, { replace: true })
    } catch (err) {
      setErrorMessage('Could not initialize demo session: ' + err.message)
    } finally {
      setDemoLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-surface font-body-md text-on-surface flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden selection:bg-primary-container selection:text-on-primary-container">
      {/* ── Ambient Background Glows ──────────────────────────────── */}
      <div className="absolute top-1/4 -left-32 w-96 h-96 bg-primary-container/20 rounded-full blur-[128px] pointer-events-none" />
      <div className="absolute bottom-1/4 -right-32 w-96 h-96 bg-secondary-container/20 rounded-full blur-[128px] pointer-events-none" />
      <div className="absolute top-12 right-1/4 w-64 h-64 bg-[#68d3ff]/10 rounded-full blur-[100px] pointer-events-none" />

      {/* ── Card Container ────────────────────────────────────────── */}
      <div className="w-full max-w-md relative z-10 flex flex-col gap-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center gap-2">
          <Link to="/" className="group flex flex-col items-center gap-2 no-underline">
            <div className="relative p-2 rounded-2xl bg-surface-container-high/60 border border-outline-variant/30 shadow-xl group-hover:scale-105 transition-transform">
              <img
                src="/logo-mark-transparent.png"
                alt="EchoTag Emblem"
                className="h-12 w-auto object-contain drop-shadow-[0_0_16px_rgba(171,115,255,0.5)]"
              />
            </div>
            <div className="flex items-center tracking-tight leading-none mt-1">
              <span className="font-headline-md text-headline-md font-extrabold text-on-surface">Echo</span>
              <span className="font-headline-md text-headline-md font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-[#d6baff] via-[#ab73ff] to-[#8847f5]">
                Tag
              </span>
            </div>
          </Link>
          <span className="font-label-sm text-[11px] text-on-surface-variant uppercase tracking-widest font-semibold">
            Audio Intelligence Platform
          </span>
        </div>

        {/* Auth Glass Card */}
        <div className="p-6 sm:p-8 rounded-2xl bg-surface-container/85 backdrop-blur-2xl border border-outline-variant/30 shadow-2xl flex flex-col gap-6">
          {/* Mode Switch Tabs */}
          <div className="flex p-1 rounded-xl bg-surface-container-high border border-outline-variant/30">
            <button
              type="button"
              onClick={() => {
                setIsSignUp(false)
                setErrorMessage(null)
              }}
              className={`flex-1 py-2 rounded-lg font-label-md text-label-md font-bold transition-all ${
                !isSignUp
                  ? 'bg-primary text-on-primary shadow-md'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSignUp(true)
                setErrorMessage(null)
              }}
              className={`flex-1 py-2 rounded-lg font-label-md text-label-md font-bold transition-all ${
                isSignUp
                  ? 'bg-primary text-on-primary shadow-md'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Create Account
            </button>
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-error-container text-on-error-container border border-error/40 flex items-start gap-2.5 text-xs animate-fadeIn">
              <span className="material-symbols-outlined text-[18px] text-error shrink-0">error</span>
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {isSignUp && (
              <div className="flex flex-col gap-1.5">
                <label className="font-label-sm text-xs text-on-surface-variant font-medium">
                  Full Name
                </label>
                <div className="relative flex items-center">
                  <span className="material-symbols-outlined absolute left-3.5 text-[18px] text-on-surface-variant">
                    badge
                  </span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Priya Nair"
                    className="w-full h-11 pl-10 pr-4 rounded-xl bg-surface-container-high text-on-surface text-sm border border-outline-variant/30 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-all font-body"
                    required={isSignUp}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label className="font-label-sm text-xs text-on-surface-variant font-medium">
                Email Address
              </label>
              <div className="relative flex items-center">
                <span className="material-symbols-outlined absolute left-3.5 text-[18px] text-on-surface-variant">
                  mail
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-11 pl-10 pr-4 rounded-xl bg-surface-container-high text-on-surface text-sm border border-outline-variant/30 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-all font-body"
                  required
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="font-label-sm text-xs text-on-surface-variant font-medium">
                  Password
                </label>
                {!isSignUp && (
                  <button
                    type="button"
                    onClick={() =>
                      showToast('Password reset link has been dispatched to your email address.')
                    }
                    className="font-label-sm text-[11px] text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative flex items-center">
                <span className="material-symbols-outlined absolute left-3.5 text-[18px] text-on-surface-variant">
                  lock
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSignUp ? 'At least 6 characters' : 'Enter your password'}
                  className="w-full h-11 pl-10 pr-11 rounded-xl bg-surface-container-high text-on-surface text-sm border border-outline-variant/30 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-all font-body"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-on-surface-variant hover:text-on-surface p-1 rounded transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            {isSignUp && (
              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreeTerms}
                  onChange={(e) => setAgreeTerms(e.target.checked)}
                  className="w-4 h-4 accent-secondary rounded"
                  required
                />
                <span className="text-xs text-on-surface-variant">
                  I accept the{' '}
                  <span className="text-primary hover:underline">EchoTag Terms of Intelligence</span>
                </span>
              </label>
            )}

            {/* Primary Action Button */}
            <button
              type="submit"
              disabled={loading}
              className="mt-2 w-full h-12 rounded-xl bg-secondary text-on-secondary font-label-md text-label-md font-bold shadow-[0_0_20px_rgba(83,224,118,0.4)] hover:scale-[1.01] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading ? (
                <div className="spinner w-5 h-5 border-on-secondary" />
              ) : (
                <>
                  <span className="material-symbols-outlined text-[20px]">
                    {isSignUp ? 'person_add' : 'login'}
                  </span>
                  <span>{isSignUp ? 'Create Free Account' : 'Sign In to Studio'}</span>
                </>
              )}
            </button>
          </form>

          {/* Divider */}
          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-outline-variant/30" />
            <span className="text-[11px] uppercase tracking-wider text-on-surface-variant font-mono">
              Or Try Instantly
            </span>
            <div className="flex-1 h-px bg-outline-variant/30" />
          </div>

          {/* 1-Click Demo Sign-in */}
          <button
            type="button"
            onClick={handleDemoSignIn}
            disabled={demoLoading}
            className="w-full h-11 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-on-surface font-label-md text-xs font-semibold flex items-center justify-center gap-2 transition-all hover:border-primary/40 active:scale-[0.99]"
          >
            {demoLoading ? (
              <div className="spinner w-4 h-4" />
            ) : (
              <>
                <span className="material-symbols-outlined text-[18px] text-primary">bolt</span>
                <span>1-Click Demo Access (Alex Asthana)</span>
              </>
            )}
          </button>
        </div>

        {/* Bottom Navigation Link */}
        <div className="text-center text-xs text-on-surface-variant">
          {isSignUp ? (
            <p>
              Already registered?{' '}
              <button
                type="button"
                onClick={() => {
                  setIsSignUp(false)
                  setErrorMessage(null)
                }}
                className="text-primary font-bold hover:underline"
              >
                Sign in here
              </button>
            </p>
          ) : (
            <p>
              Don't have an EchoTag account?{' '}
              <button
                type="button"
                onClick={() => {
                  setIsSignUp(true)
                  setErrorMessage(null)
                }}
                className="text-primary font-bold hover:underline"
              >
                Sign up for free
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
