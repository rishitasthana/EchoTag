import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { getRecentJobs } from '../api/client'
import { usePlayer } from '../context/usePlayer'

export default function HomePage() {
  const navigate = useNavigate()
  const { loadTrack, showToast } = usePlayer()
  const [backendJobs, setBackendJobs] = useState([])
  const [activeFilter, setActiveFilter] = useState('All')

  useEffect(() => {
    async function fetchJobs() {
      try {
        const data = await getRecentJobs(10)
        setBackendJobs(data.jobs || [])
      } catch (err) {
        console.warn('Could not fetch backend jobs, fallback to demo sessions:', err)
      }
    }
    fetchJobs()
  }, [])

  const filterOptions = ['All', 'Podcasts', 'Lectures', 'Meetings', 'AI Smart Tags']

  // Curated demo sessions for "Continue Listening" carousel matching Stitch designs
  const continueListeningCards = [
    {
      id: 'demo-1',
      title: 'Autonomous AI Agents & Memory Architecture',
      subtitle: 'Stanford AI Lab • 42m remaining',
      category: 'Podcasts',
      progress: 65,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDSr4Ht5WNseGDiBtJ6DY9w7D8kCsqvGcOawI5U1sDPLlCzCwpaIrWt4I4KkE8ccTJ5kkl_OuzlCUDEeD7YRXPw5NYMIaTzEmEBL1v_LSfLt7ZITgHvBE_L4vV0vaeeYbB2whqupLYVS_ew_zvIFx5oVO3gXGxMKFhOta95aVh_W_xdYEpChY_zYQKSNLNASYU3PGKcZn0kpmGbKKYGKbJ4o_sLTIP3x5TEvUlKKw',
    },
    {
      id: 'demo-2',
      title: 'Q3 Product Strategy & Roadmap Review',
      subtitle: 'Exec Sync • 18m remaining',
      category: 'Meetings',
      progress: 30,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAyHVcUjjbPSXRhhJXafp2hWma0yJxq19h3H3IlCfcdrgOZIObeN03eEUgX6srtljvCLOcWIEF5kXNZJ5zu2QPDoxUnW79XhJm9y7fznt1qlLVGYsl3GQez06aU29rMIzwrq0JlEJ7xOSXi1wzt61vVLzuzBrnHG_FW7wq74JYA0Zl45bjI1_kv7T_WkFJ1Gc5k2QHB3U6N0Pk_xvNoiv7t0badRQUdrC-x3NuB2w',
    },
    {
      id: 'demo-4',
      title: 'The Neuroscience of Deep Focus',
      subtitle: 'Huberman Lab • 55m remaining',
      category: 'Lectures',
      progress: 80,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDD5f3NiiI-3E-JM3GLyKFiz_Y-XvLDZjCCr5suabqJhQz9PHSmHjfJZiDIxNK4AsZ2nMSjFd5oPIzfJnmwvnGo1lskQ_F7pm0nVPV026uXFS1QIASKTBHj9vwAgUZDEFBJfaYEMNQMlHpLi4CQ12CSzVeQhM-iljgoJmWCCIKC5COgMToU1RoWaq7xHHcLFfOJ7eCzsOdDkqod_SEjM7FiEgHzG4bT32h44gSxwg',
    },
  ]

  // Curated recent list matching Stitch designs
  const defaultRecentItems = [
    {
      id: 'demo-3',
      title: 'TechCrunch Founder Pitch Session',
      subtitle: 'Demo Day Series A Prep • 2 speakers',
      category: 'Meetings',
      timeAgo: '2h ago',
      duration: '34:12',
      chaptersCount: 8,
      actionsCount: 3,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBEBiiuaICUKwh5LcT2ZeZ6eTUkhKEPl6vx4zRQ9-vUQQDO7XSW6EZ8BIACwRRPFKsKCM6mgQJJOblNJkLNVUw9UvOSTxMKuSY24uITsoZ_6awlcGH09EHn62su5-mIvypAjiZ-AHUqisV3gbzkCQEBI4AwxbYq49iJa1jzJFKVh6CfSU4vJo3T61nmDVZkh3109Ky2VD84tuok4YvRHpLRNR7QgAL0cPJvFL5_Sg',
    },
    {
      id: 'demo-5',
      title: 'Distributed Systems & Paxos Consensus',
      subtitle: 'MIT 6.824 Graduate Lecture • Keynote',
      category: 'Lectures',
      timeAgo: 'Yesterday',
      duration: '1:12:40',
      chaptersCount: 14,
      actionsCount: 5,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDP45tJqR-1RyVB6K96P2tdaDmhEGXg4Pm4FjKp0tPbCRglOVaiwaXkDRKq01UZxrFRrJYPuJxF3bG5Pj_upqHUxWoVL-JGIDPLbqq5ab_UYmLYCJrWaF9tAlhao45cSQHrjO6c3Yss3rH-1sqa24nDREZr6id3EqofVkalJ-tYyTqUm6kJa2VVX4bLAB3iyS-A4VyWdQ0SIBNBBIDQeRiq2V46oWOMdmVFNo7jww',
    },
  ]

  // Merge backend completed jobs into recent sessions if any exist
  const mergedRecentItems = [
    ...backendJobs.map((job) => ({
      id: job.job_id,
      title: job.filename?.replace(/\.[^/.]+$/, '') || 'Studio Recording',
      subtitle: `Uploaded ${new Date(job.upload_time).toLocaleDateString()} • Status: ${job.status}`,
      category: 'Podcasts',
      timeAgo: 'Recent',
      duration: 'Audio File',
      chaptersCount: 1,
      actionsCount: 2,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBEBiiuaICUKwh5LcT2ZeZ6eTUkhKEPl6vx4zRQ9-vUQQDO7XSW6EZ8BIACwRRPFKsKCM6mgQJJOblNJkLNVUw9UvOSTxMKuSY24uITsoZ_6awlcGH09EHn62su5-mIvypAjiZ-AHUqisV3gbzkCQEBI4AwxbYq49iJa1jzJFKVh6CfSU4vJo3T61nmDVZkh3109Ky2VD84tuok4YvRHpLRNR7QgAL0cPJvFL5_Sg',
    })),
    ...defaultRecentItems,
  ]

  const filteredContinueCards = continueListeningCards.filter((card) => {
    if (activeFilter === 'All' || activeFilter === 'AI Smart Tags') return true
    return card.category === activeFilter
  })

  const filteredRecentItems = mergedRecentItems.filter((item) => {
    if (activeFilter === 'All' || activeFilter === 'AI Smart Tags') return true
    return item.category === activeFilter
  })

  return (
    <AppLayout subtitle="Home">
      <div className="flex flex-col w-full pb-8">
        {/* ── Greeting Header & Filter Pills ─────────────────────── */}
        <section className="flex flex-col px-4 sm:px-6 pt-4 gap-2">
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-extrabold tracking-tight">
                Good evening, Maya
              </h1>
              <span className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
                Audio engine ready • {mergedRecentItems.length} files analyzed
              </span>
            </div>
            <button
              aria-label="Audio Intelligence Sync"
              onClick={() => showToast('Neural Acoustic Pipeline synchronized')}
              className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-primary hover:text-on-surface hover:scale-105 active:scale-90 transition-all shadow-md"
            >
              <span className="material-symbols-outlined text-[20px]">bolt</span>
            </button>
          </div>

          {/* Filter Pills Carousel */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-2 -mx-4 px-4 sm:-mx-6 sm:px-6">
            {filterOptions.map((filter) => {
              const isActive = activeFilter === filter
              return (
                <button
                  key={filter}
                  onClick={() => {
                    setActiveFilter(filter)
                    showToast(`${filter} filter applied`)
                  }}
                  className={`px-4 py-1.5 rounded-full font-label-md text-label-md whitespace-nowrap transition-all active:scale-95 flex items-center gap-1 ${
                    isActive
                      ? 'bg-on-surface text-surface font-bold shadow-sm'
                      : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {filter === 'AI Smart Tags' && (
                    <span className="material-symbols-outlined text-[14px] text-primary">auto_awesome</span>
                  )}
                  {filter}
                </button>
              )
            })}
          </div>
        </section>

        {/* ── Hero Feature Banner ─────────────────────────────────── */}
        <section className="px-4 sm:px-6 mt-4">
          <div className="relative w-full rounded-xl bg-gradient-to-br from-surface-container-high via-surface-container to-surface-container-low p-5 sm:p-7 overflow-hidden shadow-xl border border-outline-variant/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            {/* Ambient Glow Blobs */}
            <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-primary-container/20 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-10 -left-10 w-44 h-44 rounded-full bg-secondary-container/25 blur-3xl pointer-events-none" />

            <div className="relative z-10 flex flex-col gap-2.5 max-w-xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit">
                <span className="material-symbols-outlined text-[14px]">graphic_eq</span>
                <span className="font-code-sm text-code-sm uppercase tracking-wider text-[10px]">
                  Model v4.2 • 99.4% Acc
                </span>
              </div>
              <h2 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-bold leading-tight">
                Turn every recording into knowledge
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed">
                Upload audio files & let EchoTag transcribe, summarize, and extract actionable insights automatically.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  onClick={() => navigate('/upload')}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-secondary text-on-secondary font-label-md text-label-md shadow-[0_0_18px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95 transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                  Upload Audio
                </button>
                <button
                  onClick={() => navigate('/explore')}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-surface-container-highest text-on-surface font-label-md text-label-md active:scale-95 hover:bg-surface-container-high transition-all border border-outline-variant/30"
                >
                  Explore Library
                </button>
              </div>
            </div>

            {/* Logo Showcase Badge */}
            <div className="hidden md:flex flex-col items-center justify-center p-3 rounded-xl bg-surface-container-lowest/60 border border-outline-variant/30 shadow-inner relative z-10 shrink-0">
              <img
                src="/logo-full.png"
                alt="EchoTag Audio Intelligence"
                className="w-56 h-auto object-contain rounded-lg shadow-lg hover:scale-105 transition-transform"
              />
            </div>
          </div>
        </section>

        {/* ── Section 1: Continue Listening ───────────────────────── */}
        <section className="flex flex-col mt-7 gap-2">
          <div className="flex items-center justify-between px-4 sm:px-6">
            <div className="flex flex-col">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">Continue Listening</h2>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                Jump straight into highlighted bookmarks
              </span>
            </div>
            <button
              onClick={() => navigate('/explore')}
              className="font-label-md text-label-md text-secondary hover:underline"
            >
              See all
            </button>
          </div>

          {/* Horizontal Scroll List */}
          <div className="flex gap-4 overflow-x-auto no-scrollbar px-4 sm:px-6 pt-1 pb-3">
            {filteredContinueCards.map((card) => (
              <div
                key={card.id}
                className="w-48 sm:w-52 flex-shrink-0 flex flex-col p-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all duration-200 group cursor-pointer"
                onClick={() => navigate(`/player/${card.id}`)}
              >
                <div className="relative w-full aspect-square rounded-lg overflow-hidden bg-surface-container-highest mb-2.5">
                  <img
                    src={card.cover}
                    alt={card.title}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/80 via-transparent to-transparent" />
                  <button
                    aria-label="Play Track"
                    onClick={(e) => {
                      e.stopPropagation()
                      loadTrack(card.id, { title: card.title, cover_art: card.cover })
                      navigate(`/player/${card.id}`)
                    }}
                    className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-secondary text-on-secondary flex items-center justify-center shadow-[0_4px_16px_rgba(83,224,118,0.5)] transform translate-y-1 group-hover:translate-y-0 transition-transform active:scale-95"
                  >
                    <span className="material-symbols-outlined text-[22px]">play_arrow</span>
                  </button>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-body-md text-body-md text-on-surface font-semibold truncate group-hover:text-primary transition-colors">
                    {card.title}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant truncate mt-0.5">
                    {card.subtitle}
                  </span>
                  <div className="w-full h-1 bg-surface-container-highest rounded-full overflow-hidden mt-2">
                    <div
                      className="h-full bg-secondary rounded-full shadow-[0_0_6px_rgba(83,224,118,0.7)]"
                      style={{ width: `${card.progress}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── Section 2: Recently Uploaded ────────────────────────── */}
        <section className="flex flex-col mt-7 gap-2">
          <div className="flex items-center justify-between px-4 sm:px-6">
            <div className="flex flex-col">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">Recently Uploaded</h2>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                Real-time transcripts & semantic analysis
              </span>
            </div>
            <span className="material-symbols-outlined text-primary text-[20px]">filter_alt</span>
          </div>

          {/* Uploads List Cards */}
          <div className="flex flex-col gap-2 px-4 sm:px-6">
            {filteredRecentItems.map((item) => (
              <div
                key={item.id}
                onClick={() => navigate(`/player/${item.id}`)}
                className="flex items-center gap-3 p-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all duration-200 active:scale-[0.99] cursor-pointer"
              >
                <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-surface-container-highest flex-shrink-0">
                  <img
                    src={item.cover}
                    alt={item.title}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute bottom-1 right-1 font-code-sm text-code-sm text-[10px] px-1 py-0.5 rounded bg-surface-container-lowest/85 text-on-surface">
                    {item.duration}
                  </span>
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-body-md text-body-md text-on-surface font-semibold truncate hover:text-primary transition-colors">
                      {item.title}
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant flex-shrink-0">
                      {item.timeAgo}
                    </span>
                  </div>
                  <span className="font-label-sm text-label-sm text-on-surface-variant truncate">
                    {item.subtitle}
                  </span>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary/15 text-secondary font-label-sm text-label-sm text-[10px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                      Processed • {item.chaptersCount} Chapters
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary font-label-sm text-label-sm text-[10px]">
                      <span className="material-symbols-outlined text-[11px]">task_alt</span>
                      {item.actionsCount} Action Items
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── Section 3: Feature Highlights (Bottom of Feed) ─────── */}
        <section className="flex flex-col mt-8 gap-3 px-4 sm:px-6">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
            Studio Intelligence Engine
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-high/60 backdrop-blur-sm border border-outline-variant/20">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">short_text</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-md text-body-md text-on-surface font-bold">Instant AI Summaries</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  Executive brevity at your fingertips. Generate 1-minute executive TL;DRs or deep multi-page synthesis in seconds.
                </span>
              </div>
            </div>

            <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-high/60 backdrop-blur-sm border border-outline-variant/20">
              <div className="w-10 h-10 rounded-lg bg-secondary/10 flex items-center justify-center text-secondary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">segment</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-md text-body-md text-on-surface font-bold">Smart Semantic Chapters</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  Auto-detected topical segments split prolonged lectures and 3-hour podcasts into logical jump points.
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </AppLayout>
  )
}
