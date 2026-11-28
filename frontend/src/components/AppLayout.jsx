import React, { useState, useRef, useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { usePlayer } from '../context/usePlayer'
import { useAuth } from '../context/useAuth'

export default function AppLayout({ children, _title = 'EchoTag', subtitle = 'Home' }) {
  const location = useLocation()
  const navigate = useNavigate()
  const { currentJobId, isPlaying, trackMeta, togglePlay, currentTime, duration, showToast, toastMessage } = usePlayer()
  const { user, isAuthenticated, logout } = useAuth()
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef(null)

  // Close profile dropdown on click outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setProfileMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const currentPath = location.pathname
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  return (
    <div className="bg-surface font-body-md text-body-md text-on-surface min-h-screen flex flex-col antialiased selection:bg-primary-container selection:text-on-primary-container relative">
      {/* ── Fixed Top Header ────────────────────────────────────── */}
      <header className="fixed top-0 w-full z-50 bg-surface-container-lowest/85 backdrop-blur-xl shadow-[0_4px_24px_rgba(0,0,0,0.5)] border-b border-outline-variant/15 pt-safe">
        <div className="h-16 px-4 sm:px-6 max-w-7xl mx-auto flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group text-inherit no-underline">
            {/* EchoTag Brand Mark Emblem */}
            <div className="relative flex items-center justify-center">
              <img
                alt="EchoTag Audio Intelligence Emblem"
                className="h-10 w-auto object-contain transition-transform group-hover:scale-105 drop-shadow-[0_0_14px_rgba(171,115,255,0.45)]"
                src="/logo-mark-transparent.png"
              />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center tracking-tight leading-none">
                <span className="font-headline-sm text-headline-sm font-extrabold text-on-surface">Echo</span>
                <span className="font-headline-sm text-headline-sm font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-[#d6baff] via-[#ab73ff] to-[#8847f5]">Tag</span>
              </div>
              <span className="font-label-sm text-[10px] text-on-surface-variant uppercase tracking-widest font-semibold mt-0.5">
                Audio Intelligence {subtitle ? `• ${subtitle}` : ''}
              </span>
            </div>
          </Link>

          {/* Right Action Icons */}
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              aria-label="Search"
              onClick={() => navigate('/explore')}
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
            >
              <span className="material-symbols-outlined text-[22px]">search</span>
            </button>
            <button
              aria-label="Notifications"
              onClick={() => showToast('EchoTag Audio Intelligence Active • Whisper ASR Ready')}
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors relative"
            >
              <span className="material-symbols-outlined text-[22px]">notifications</span>
              <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
            </button>
            {isAuthenticated ? (
              <div className="relative" ref={profileMenuRef}>
                <button
                  aria-label="User Profile"
                  onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                  className="flex items-center gap-2 p-1 rounded-full hover:bg-surface-container transition-all group"
                >
                  <div className="w-8 h-8 rounded-full bg-primary/20 border border-primary/40 flex items-center justify-center text-primary font-bold text-xs group-hover:border-primary transition-all">
                    {(user?.name || 'Alex').slice(0, 2).toUpperCase()}
                  </div>
                  <span className="hidden sm:inline font-body-sm text-xs font-semibold text-on-surface truncate max-w-[100px]">
                    {user?.name?.split(' ')[0] || 'Account'}
                  </span>
                  <span className="material-symbols-outlined text-[16px] text-on-surface-variant hidden sm:inline">
                    expand_more
                  </span>
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 top-12 w-64 rounded-2xl bg-surface-container-highest/95 backdrop-blur-2xl border border-outline-variant/30 shadow-2xl p-2 z-50 flex flex-col gap-1 animate-fadeIn">
                    <div className="p-3 rounded-xl bg-surface-container border border-outline-variant/20 flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-on-surface truncate">
                          {user?.name || 'Alex Asthana'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-primary/20 text-primary border border-primary/30">
                          {user?.tier || 'Pro'}
                        </span>
                      </div>
                      <span className="text-[11px] text-on-surface-variant truncate font-mono">
                        {user?.email || 'user@echotag.ai'}
                      </span>
                    </div>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/upload')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-secondary">cloud_upload</span>
                      <span>Upload Recording</span>
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/explore')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary">library_music</span>
                      <span>Explore Library</span>
                    </button>

                    <div className="h-px bg-outline-variant/20 my-1" />

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        logout()
                        showToast('Signed out of EchoTag Studio')
                        navigate('/login')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-red-300 hover:bg-red-500/10 transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px]">logout</span>
                      <span>Log Out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  to="/login"
                  className="px-3 py-1.5 rounded-full bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-bold text-on-surface transition-all active:scale-95 flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-[15px]">login</span>
                  <span>Sign In</span>
                </Link>
                <Link
                  to="/signup"
                  className="hidden sm:flex px-3.5 py-1.5 rounded-full bg-primary text-on-primary text-xs font-bold shadow hover:scale-105 active:scale-95 transition-all items-center gap-1"
                >
                  <span>Sign Up</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Main Content Area ───────────────────────────────────── */}
      <main className="flex flex-col relative w-full pt-16 pb-36 min-h-screen max-w-7xl mx-auto">
        {children}
      </main>

      {/* ── Floating Mini Player Bar (shown when track is active) ── */}
      {currentJobId && (
        <div className="fixed bottom-16 sm:bottom-20 inset-x-0 z-40 px-3 sm:px-6 pointer-events-none">
          <div className="pointer-events-auto mx-auto max-w-2xl bg-surface-container-high/95 backdrop-blur-xl rounded-xl p-2.5 sm:p-3 shadow-[0_12px_32px_rgba(0,0,0,0.85)] border border-outline-variant/30 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-1">
              <div
                className="flex items-center gap-3 min-w-0 cursor-pointer flex-1"
                onClick={() => navigate(`/player/${currentJobId}`)}
              >
                {trackMeta?.cover_art ? (
                  <img
                    src={trackMeta.cover_art}
                    alt="Track Cover"
                    className="w-10 h-10 rounded-lg object-cover flex-shrink-0 shadow-md ring-1 ring-outline-variant/30"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-surface-container-highest flex-shrink-0 relative overflow-hidden flex items-center justify-center shadow-md">
                    <span className="material-symbols-outlined text-primary text-[20px] animate-pulse">
                      graphic_eq
                    </span>
                  </div>
                )}
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-body-sm text-body-sm text-on-surface truncate font-semibold hover:text-primary transition-colors">
                      {trackMeta?.title || trackMeta?.filename || 'Active Recording'}
                    </span>
                    <span className="font-code-sm text-code-sm px-1.5 py-0.5 rounded-full bg-primary/10 text-primary uppercase text-[9px] tracking-wider font-semibold">
                      AI SYNC
                    </span>
                  </div>
                  <span className="font-label-sm text-label-sm text-on-surface-variant truncate">
                    {trackMeta?.chapters?.length
                      ? `${trackMeta.chapters.length} Chapters • Tap to inspect studio`
                      : 'Audio Intelligence Playback'}
                  </span>
                </div>
              </div>

              {/* Controls */}
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  aria-label="Inspect Full Studio"
                  onClick={() => navigate(`/player/${currentJobId}`)}
                  className="w-9 h-9 flex items-center justify-center text-on-surface-variant hover:text-primary transition-colors"
                >
                  <span className="material-symbols-outlined text-[20px]">auto_awesome</span>
                </button>
                <button
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={togglePlay}
                  className="w-11 h-11 flex items-center justify-center rounded-full bg-secondary text-on-secondary shadow-[0_0_16px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95 transition-transform"
                >
                  <span className="material-symbols-outlined text-[24px]">
                    {isPlaying ? 'pause' : 'play_arrow'}
                  </span>
                </button>
              </div>
            </div>

            {/* Micro Scrubber */}
            <div className="w-full px-1 pt-2">
              <div className="w-full h-1 bg-surface-container-highest rounded-full overflow-hidden">
                <div
                  className="h-full bg-secondary rounded-full shadow-[0_0_8px_rgba(83,224,118,0.6)] transition-all duration-150"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Fixed Bottom Navigation Dock ────────────────────────── */}
      <nav className="fixed bottom-0 w-full z-50 pb-safe bg-surface-container-lowest/95 backdrop-blur-xl border-t border-outline-variant/20 shadow-[0_-4px_24px_rgba(0,0,0,0.6)]">
        <div className="max-w-md mx-auto flex justify-around items-center h-16 px-2">
          {/* Home */}
          <Link
            to="/"
            className={`flex flex-col items-center justify-center min-w-[54px] min-h-[44px] gap-0.5 transition-colors no-underline ${
              currentPath === '/' ? 'text-secondary font-bold' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-[22px]">home</span>
            <span className="font-label-sm text-label-sm tracking-tight">Home</span>
          </Link>

          {/* Explore */}
          <Link
            to="/explore"
            className={`flex flex-col items-center justify-center min-w-[54px] min-h-[44px] gap-0.5 transition-colors no-underline ${
              currentPath === '/explore' ? 'text-secondary font-bold' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-[22px]">explore</span>
            <span className="font-label-sm text-label-sm tracking-tight">Explore</span>
          </Link>

          {/* Upload (Primary Accent CTA) */}
          <Link
            to="/upload"
            className="flex flex-col items-center justify-center min-w-[54px] min-h-[44px] gap-0.5 transition-transform active:scale-95 group no-underline"
          >
            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-primary-container to-secondary flex items-center justify-center shadow-[0_0_16px_rgba(171,115,255,0.4)] text-on-primary group-hover:scale-105 transition-transform">
              <span className="material-symbols-outlined text-[22px]">add</span>
            </div>
            <span className="font-label-sm text-label-sm tracking-tight text-on-surface-variant group-hover:text-on-surface">Upload</span>
          </Link>

          {/* Studio Player / Active */}
          <button
            onClick={() => {
              if (currentJobId) navigate(`/player/${currentJobId}`)
              else navigate('/player/demo-1')
            }}
            className={`flex flex-col items-center justify-center min-w-[54px] min-h-[44px] gap-0.5 transition-colors ${
              currentPath.startsWith('/player') ? 'text-secondary font-bold' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-[22px]">equalizer</span>
            <span className="font-label-sm text-label-sm tracking-tight">Studio</span>
          </button>
        </div>
      </nav>

      {/* ── Toast Notification ─────────────────────────────────── */}
      <div
        className={`fixed top-20 inset-x-4 z-50 transition-all duration-300 pointer-events-none flex justify-center ${
          toastMessage ? 'transform translate-y-0 opacity-100' : 'transform -translate-y-24 opacity-0'
        }`}
      >
        <div className="px-4 py-2 rounded-full bg-surface-container-highest shadow-[0_8px_24px_rgba(0,0,0,0.85)] border border-outline-variant/30 flex items-center gap-2">
          <span className="material-symbols-outlined text-secondary text-[18px]">check_circle</span>
          <span className="font-label-md text-label-md text-on-surface">{toastMessage}</span>
        </div>
      </div>
    </div>
  )
}
