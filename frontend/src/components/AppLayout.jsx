import React, { useState, useRef, useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { usePlayer } from '../context/usePlayer'
import { useAuth } from '../context/useAuth'
import { getRecentJobs } from '../api/client'
import { lastOpenedRecording, pickStudioRecording } from '../utils/studioRecording'

export default function AppLayout({ children, _title = 'EchoTag', subtitle = 'Home' }) {
  const location = useLocation()
  const navigate = useNavigate()
  const { currentJobId, isPlaying, trackMeta, togglePlay, currentTime, duration, showToast, toastMessage } = usePlayer()
  const { user, isAuthenticated, logout, loginDemoAccount } = useAuth()
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef(null)
  const [notifsOpen, setNotifsOpen] = useState(false)
  const notifsRef = useRef(null)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  )

  useEffect(() => {
    const onUp = () => setIsOnline(true)
    const onDown = () => setIsOnline(false)
    window.addEventListener('online', onUp)
    window.addEventListener('offline', onDown)
    return () => {
      window.removeEventListener('online', onUp)
      window.removeEventListener('offline', onDown)
    }
  }, [])

  const [notifications, setNotifications] = useState(() => {
    const saved = localStorage.getItem('echotag_notifications')
    if (saved) {
      try {
        return JSON.parse(saved)
      } catch {
        // fallback
      }
    }
    return [
      {
        id: 'notif-1',
        title: 'Pipeline Ready',
        message: 'Faster-Whisper small model loaded with CPU int8 inference.',
        time: 'Just now',
        type: 'done',
        read: false,
      },
      {
        id: 'notif-2',
        title: 'Acoustic Index Ready',
        message: 'TextTiling adaptive boundary depth scoring calibrated.',
        time: '5m ago',
        type: 'info',
        read: false,
      },
      {
        id: 'notif-3',
        title: 'Audio Ingest Active',
        message: 'Ready to ingest files up to 500MB and stream YouTube URLs.',
        time: '12m ago',
        type: 'info',
        read: true,
      },
    ]
  })

  // Listen for real-time notification events
  useEffect(() => {
    function handleNewNotif(e) {
      if (!e.detail) return
      setNotifications((prev) => {
        const next = [
          {
            id: `notif-${Date.now()}-${Math.random()}`,
            title: e.detail.title || 'Pipeline Update',
            message: e.detail.message || '',
            time: 'Just now',
            type: e.detail.type || 'done',
            read: false,
            link: e.detail.link,
          },
          ...prev,
        ].slice(0, 20)
        localStorage.setItem('echotag_notifications', JSON.stringify(next))
        return next
      })
    }
    window.addEventListener('echotag:notification', handleNewNotif)
    return () => window.removeEventListener('echotag:notification', handleNewNotif)
  }, [])

  const markAllAsRead = () => {
    setNotifications((prev) => {
      const updated = prev.map((n) => ({ ...n, read: true }))
      localStorage.setItem('echotag_notifications', JSON.stringify(updated))
      return updated
    })
    showToast('All notifications marked as read')
  }

  const unreadCount = notifications.filter((n) => !n.read).length

  // Close dropdowns on click outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setProfileMenuOpen(false)
      }
      if (notifsRef.current && !notifsRef.current.contains(e.target)) {
        setNotifsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const currentPath = location.pathname

  async function openStudio() {
    if (currentPath.startsWith('/player')) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    if (!isAuthenticated) {
      showToast('Sign in to open your recordings in Studio')
      navigate('/login')
      return
    }
    const preferredId = currentJobId || lastOpenedRecording()
    try {
      const data = await getRecentJobs()
      const jobId = pickStudioRecording(Array.isArray(data) ? data : data.jobs || [], preferredId)
      if (jobId) {
        navigate(`/player/${jobId}`)
      } else {
        showToast('Add a recording first, then open it in Studio')
        navigate('/upload')
      }
    } catch {
      // Finished recordings can be read offline, so still try the last one
      if (preferredId) navigate(`/player/${preferredId}`)
      else showToast('Could not reach the server to open Studio')
    }
  }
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
              type="button"
              onClick={() => navigate('/explore')}
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
            >
              <span className="sr-only">Search</span>
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">search</span>
            </button>
            {/* Notification Bell with Event Inbox */}
            <div className="relative" ref={notifsRef}>
              <button
                type="button"
                onClick={() => setNotifsOpen((prev) => !prev)}
                className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors relative"
              >
                <span className="sr-only">Notifications</span>
                <span aria-hidden="true" className="material-symbols-outlined text-[22px]">notifications</span>
                {unreadCount > 0 ? (
                  <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-secondary text-surface text-[10px] font-bold flex items-center justify-center shadow-[0_0_8px_rgba(83,224,118,0.8)]">
                    {unreadCount}
                  </span>
                ) : (
                  <span className="absolute top-2.5 right-2.5 w-1.5 h-1.5 rounded-full bg-outline-variant/40" />
                )}
              </button>

              {notifsOpen && (
                <div className="absolute right-0 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 top-12 w-80 sm:w-96 rounded-2xl bg-surface-container-highest/95 backdrop-blur-2xl border border-outline-variant/30 shadow-2xl p-3 z-50 flex flex-col gap-2 animate-fadeIn max-h-[480px]">
                  <div className="flex items-center justify-between px-1 pb-2 border-b border-outline-variant/20">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-on-surface">Event Inbox</span>
                      {unreadCount > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold bg-secondary/20 text-secondary border border-secondary/30">
                          {unreadCount} new
                        </span>
                      )}
                    </div>
                    {unreadCount > 0 && (
                      <button
                        onClick={markAllAsRead}
                        className="text-xs text-primary hover:underline font-semibold"
                      >
                        Mark all as read
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5 overflow-y-auto no-scrollbar max-h-80 pr-0.5">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-on-surface-variant">
                        No notifications yet.
                      </div>
                    ) : (
                      notifications.slice(0, 20).map((n) => (
                        <div
                          key={n.id}
                          onClick={() => {
                            if (n.link) {
                              setNotifsOpen(false)
                              navigate(n.link)
                            }
                          }}
                          className={`p-2.5 rounded-xl transition-colors flex items-start gap-2.5 text-left ${n.read ? 'bg-surface-container/40' : 'bg-surface-container border border-primary/20'
                            } ${n.link ? 'cursor-pointer hover:bg-surface-container-high' : ''}`}
                        >
                          <span className={`material-symbols-outlined text-[18px] shrink-0 mt-0.5 ${n.type === 'done' ? 'text-secondary' : n.type === 'failed' ? 'text-red-400' : 'text-primary'
                            }`}>
                            {n.type === 'done' ? 'check_circle' : n.type === 'failed' ? 'error' : 'info'}
                          </span>
                          <div className="flex flex-col min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className={`text-xs truncate ${n.read ? 'text-on-surface' : 'font-bold text-on-surface'}`}>
                                {n.title}
                              </span>
                              <span className="text-[10px] text-on-surface-variant shrink-0">{n.time}</span>
                            </div>
                            <p className="text-[11px] text-on-surface-variant line-clamp-2 mt-0.5">
                              {n.message}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            {isAuthenticated ? (
              <div className="relative flex items-center gap-1.5" ref={profileMenuRef}>
                <button
                  type="button"
                  aria-label="User Profile"
                  onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                  className="flex items-center justify-center w-9 h-9 rounded-full bg-primary/20 border border-primary/40 text-primary hover:border-primary transition-all"
                  title={user?.name || 'User Profile'}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 fill-current">
                    <path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                  className="hidden sm:flex items-center gap-1 px-1.5 py-1 rounded-full hover:bg-surface-container transition-all text-xs font-semibold text-on-surface"
                >
                  <span className="truncate max-w-[100px]">
                    {user?.name?.split(' ')[0] || 'Account'}
                  </span>
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-on-surface-variant">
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

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/ask')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-secondary">forum</span>
                      <span>Ask Your Library</span>
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/workspaces')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary">groups</span>
                      <span>Workspaces</span>
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/about/evaluation')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-secondary">analytics</span>
                      <span>Evaluation Metrics</span>
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/monitoring')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary">monitor_heart</span>
                      <span>Monitoring</span>
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/entities')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary">hub</span>
                      <span>Entities Index</span>
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/playlists')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-secondary">queue_music</span>
                      <span>Topic Playlists</span>
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/compare')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary">compare_arrows</span>
                      <span>Compare Recordings</span>
                    </button>

                    <button
                      onClick={() => {
                        setProfileMenuOpen(false)
                        navigate('/settings/api')
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-secondary">tune</span>
                      <span>Settings & API</span>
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
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await loginDemoAccount()
                      showToast('Logged in as Demo Evaluator')
                    } catch {
                      showToast('Could not load demo account')
                    }
                  }}
                  className="flex px-2.5 sm:px-3 py-1.5 rounded-full bg-secondary hover:bg-secondary/90 text-on-secondary border border-secondary/40 text-xs font-bold transition-all active:scale-95 items-center gap-1 shadow-sm"
                  title="One-click demo login"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[15px] text-on-secondary">bolt</span>
                  <span className="hidden sm:inline">Try demo account</span>
                  <span className="sm:hidden">Demo</span>
                </button>
                <Link
                  to="/about/evaluation"
                  className="hidden sm:flex px-3 py-1.5 rounded-full bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-semibold text-on-surface-variant hover:text-on-surface transition-all items-center gap-1"
                  title="Benchmark Evaluation Metrics"
                >
                  <span className="material-symbols-outlined text-[15px]">analytics</span>
                  <span>Benchmarks</span>
                </Link>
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
      <main className="flex flex-col relative w-full pt-20 sm:pt-24 pb-48 min-h-screen max-w-7xl mx-auto">
        {!isOnline && (
          <div className="mx-4 sm:mx-6 mb-3 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px]">cloud_off</span>
              Offline mode — app shell and opened transcripts, chapters, and notes remain available read-only.
            </span>
          </div>
        )}
        {children}
      </main>

      {/* ── Floating Mini Player Bar (shown when track is active) ── */}
      {currentJobId && (
        <div className="fixed bottom-[76px] sm:bottom-[82px] inset-x-0 z-40 px-3 sm:px-6 pointer-events-none pb-[env(safe-area-inset-bottom,0px)]">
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
                      ? `${trackMeta.chapters.length === 1 ? '1 chapter' : `${trackMeta.chapters.length} chapters`} • Tap to inspect studio`
                      : 'Audio Intelligence Playback'}
                  </span>
                </div>
              </div>

              {/* Controls */}
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => navigate(`/player/${currentJobId}`)}
                  className="w-9 h-9 flex items-center justify-center text-on-surface-variant hover:text-primary transition-colors"
                >
                  <span className="sr-only">Inspect Full Studio</span>
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">auto_awesome</span>
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  className="w-11 h-11 flex items-center justify-center rounded-full bg-secondary text-on-secondary shadow-[0_0_16px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95 transition-transform"
                >
                  <span className="sr-only">{isPlaying ? 'Pause' : 'Play'}</span>
                  <span aria-hidden="true" className="material-symbols-outlined text-[24px]">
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
      <nav className="fixed bottom-0 w-full z-50 pb-[env(safe-area-inset-bottom,0px)] bg-surface-container-lowest/95 backdrop-blur-xl border-t border-outline-variant/20 shadow-[0_-4px_24px_rgba(0,0,0,0.6)]">
        <div className="max-w-md mx-auto flex justify-around items-center h-[70px] px-2 py-1">
          {/* Home */}
          <Link
            to="/"
            className={`flex flex-col items-center justify-center min-w-[54px] min-h-[48px] gap-0.5 transition-colors no-underline ${currentPath === '/' ? 'text-secondary font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
          >
            <span className="material-symbols-outlined text-[22px]">home</span>
            <span className="font-label-sm text-label-sm tracking-tight">Home</span>
          </Link>

          {/* Explore */}
          <Link
            to="/explore"
            className={`flex flex-col items-center justify-center min-w-[54px] min-h-[48px] gap-0.5 transition-colors no-underline ${currentPath === '/explore' ? 'text-secondary font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
          >
            <span className="material-symbols-outlined text-[22px]">explore</span>
            <span className="font-label-sm text-label-sm tracking-tight">Explore</span>
          </Link>

          {/* Upload (Primary Accent CTA) */}
          <Link
            to="/upload"
            className="flex flex-col items-center justify-center min-w-[54px] min-h-[48px] gap-0.5 transition-transform active:scale-95 group no-underline"
          >
            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-primary-container to-secondary flex items-center justify-center shadow-[0_0_16px_rgba(171,115,255,0.4)] text-on-primary group-hover:scale-105 transition-transform">
              <span className="material-symbols-outlined text-[22px]">add</span>
            </div>
            <span className="font-label-sm text-label-sm tracking-tight text-on-surface-variant group-hover:text-on-surface">Upload</span>
          </Link>

          {/* Studio Player / Active */}
          <button
            onClick={openStudio}
            className={`flex flex-col items-center justify-center min-w-[54px] min-h-[48px] gap-0.5 transition-colors ${currentPath.startsWith('/player') ? 'text-secondary font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
          >
            <span className="material-symbols-outlined text-[22px]">equalizer</span>
            <span className="font-label-sm text-label-sm tracking-tight">Studio</span>
          </button>
        </div>
      </nav>

      {/* ── Toast Notification ─────────────────────────────────── */}
      <div
        className={`fixed top-20 inset-x-4 z-50 transition-all duration-300 pointer-events-none flex justify-center ${toastMessage ? 'transform translate-y-0 opacity-100' : 'transform -translate-y-24 opacity-0'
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
