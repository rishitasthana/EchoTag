import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { getEntities, getEntityMentions } from '../api/client'
import { useAuth } from '../context/useAuth'

const ENTITY_TYPES = [
  { id: 'all', label: 'All Types', icon: 'hub' },
  { id: 'person', label: 'People', icon: 'person' },
  { id: 'org', label: 'Organizations', icon: 'apartment' },
  { id: 'place', label: 'Places', icon: 'location_on' },
  { id: 'date', label: 'Dates', icon: 'calendar_today' },
  { id: 'number', label: 'Numbers & Metrics', icon: 'tag' },
]

export default function EntitiesPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { isAuthenticated, loginDemoAccount } = useAuth()

  const selectedTypeParam = searchParams.get('type') || ''
  const selectedValParam = searchParams.get('value') || ''

  const [entities, setEntities] = useState([])
  const [engineInfo, setEngineInfo] = useState({ engine: 'regex', spacy_available: false })
  const [loading, setLoading] = useState(false)
  const [typeFilter, setTypeFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [mentions, setMentions] = useState([])
  const [mentionsLoading, setMentionsLoading] = useState(false)

  const loadIndex = useCallback(async () => {
    if (!isAuthenticated) {
      setEntities([])
      return
    }
    setLoading(true)
    try {
      const data = await getEntities()
      setEntities(data.entities || [])
      setEngineInfo({ engine: data.engine || 'regex', spacy_available: Boolean(data.spacy_available) })
    } catch (err) {
      console.warn('Could not load entities index:', err)
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated])

  useEffect(() => {
    loadIndex()
  }, [loadIndex])

  useEffect(() => {
    if (!isAuthenticated || !selectedTypeParam || !selectedValParam) {
      setMentions([])
      return
    }
    setMentionsLoading(true)
    getEntityMentions(selectedTypeParam, selectedValParam)
      .then((res) => setMentions(res.mentions || []))
      .catch(() => setMentions([]))
      .finally(() => setMentionsLoading(false))
  }, [isAuthenticated, selectedTypeParam, selectedValParam])

  const filteredEntities = useMemo(() => {
    return entities.filter((ent) => {
      if (typeFilter !== 'all' && ent.type !== typeFilter) return false
      if (query.trim()) {
        return ent.value.toLowerCase().includes(query.trim().toLowerCase())
      }
      return true
    })
  }, [entities, typeFilter, query])

  const handleSelectEntity = (ent) => {
    setSearchParams({ type: ent.type, value: ent.value })
  }

  return (
    <AppLayout subtitle="Entities">
      <div className="flex flex-col w-full px-4 sm:px-6 pt-4 pb-36 gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit text-[10px] font-mono uppercase tracking-wider">
              <span className="material-symbols-outlined text-[13px]">hub</span>
              Knowledge Index
            </div>
            <h1 className="font-headline-lg text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight">
              Extracted Library Entities
            </h1>
            <p className="text-sm text-on-surface-variant">
              People, organizations, places, dates, and numeric metrics linked across your recordings and chapters.
            </p>
          </div>
          {isAuthenticated && (
            <span className="px-3 py-1.5 rounded-full bg-surface-container-high border border-outline-variant/30 text-[11px] font-mono text-on-surface-variant">
              Extractor: {engineInfo.engine === 'spacy' ? 'spaCy NER' : 'Offline Regex Fallback'}
            </span>
          )}
        </div>

        {!isAuthenticated ? (
          <div className="p-8 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-4xl text-primary">hub</span>
            <h2 className="font-headline-sm font-bold text-on-surface">
              Sign in to explore entities across your recordings
            </h2>
            <p className="text-xs text-on-surface-variant max-w-md">
              Entities are scoped per account so private people, companies, and metrics stay isolated to your library.
            </p>
            <button
              type="button"
              onClick={loginDemoAccount}
              className="px-5 py-2 rounded-full bg-secondary text-on-secondary text-xs font-bold flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]">bolt</span>
              Try Demo Account
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                {ENTITY_TYPES.map((t) => {
                  const count = t.id === 'all'
                    ? entities.length
                    : entities.filter((e) => e.type === t.id).length
                  const active = typeFilter === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTypeFilter(t.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-all ${
                        active
                          ? 'bg-primary text-on-primary shadow-sm'
                          : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]">{t.icon}</span>
                      <span>{t.label}</span>
                      <span className="text-[10px] font-mono opacity-80">({count})</span>
                    </button>
                  )
                })}
              </div>

              <div className="relative sm:w-64">
                <span className="material-symbols-outlined text-[16px] text-on-surface-variant absolute left-3 top-2.5">
                  search
                </span>
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter entities..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-surface-container-high border border-outline-variant/30 text-xs text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Entity index chips */}
              <div className="lg:col-span-7 flex flex-col gap-3">
                {loading ? (
                  <div className="p-6 rounded-xl bg-surface-container flex items-center gap-2 text-xs text-on-surface-variant">
                    <div className="spinner w-4 h-4" />
                    <span>Loading library entities...</span>
                  </div>
                ) : filteredEntities.length === 0 ? (
                  <div className="p-8 rounded-xl bg-surface-container border border-dashed border-outline-variant/30 text-center text-xs text-on-surface-variant">
                    No matching entities extracted yet. Process a recording to populate your knowledge graph.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {filteredEntities.map((ent) => {
                      const isSelected =
                        selectedTypeParam === ent.type &&
                        selectedValParam.toLowerCase() === ent.value.toLowerCase()
                      return (
                        <button
                          key={`${ent.type}:${ent.value}`}
                          type="button"
                          onClick={() => handleSelectEntity(ent)}
                          className={`p-3.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-primary/15 border-primary shadow-md'
                              : 'bg-surface-container hover:bg-surface-container-high border-outline-variant/25'
                          }`}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-secondary">
                              {ent.type}
                            </span>
                            <span className="font-bold text-sm text-on-surface truncate">
                              {ent.value}
                            </span>
                            <span className="text-[11px] text-on-surface-variant">
                              {ent.recordings_count} {ent.recordings_count === 1 ? 'recording' : 'recordings'}
                            </span>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-surface-container-highest font-mono text-xs font-bold text-primary shrink-0">
                            {ent.count}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Mentions detail panel */}
              <div className="lg:col-span-5">
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3 sticky top-24">
                  <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 pb-2.5">
                    <div className="flex flex-col min-w-0">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-primary">
                        {selectedValParam ? `${selectedTypeParam} mentions` : 'Select an Entity'}
                      </span>
                      <h2 className="font-headline-sm font-bold text-on-surface truncate">
                        {selectedValParam || 'Cross-Recording Mentions'}
                      </h2>
                    </div>
                    {selectedValParam && (
                      <button
                        type="button"
                        onClick={() => setSearchParams({})}
                        className="text-xs text-on-surface-variant hover:text-on-surface"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {!selectedValParam ? (
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      Click any entity card on the left—or any entity chip on a chapter—to see every timestamped mention across your library.
                    </p>
                  ) : mentionsLoading ? (
                    <div className="flex items-center gap-2 text-xs text-on-surface-variant py-4">
                      <div className="spinner w-4 h-4" />
                      <span>Finding mentions...</span>
                    </div>
                  ) : mentions.length === 0 ? (
                    <p className="text-xs text-on-surface-variant">
                      No timestamped mentions found for "{selectedValParam}".
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2 max-h-[460px] overflow-y-auto pr-1">
                      {mentions.map((m, idx) => (
                        <button
                          key={`${m.job_id}-${m.chapter_id}-${idx}`}
                          type="button"
                          onClick={() =>
                            navigate(`/player/${m.job_id}?tab=chapters&t=${Math.max(0, Math.floor(m.timestamp || 0))}`)
                          }
                          className="p-3 rounded-xl bg-surface-container-high/70 hover:bg-surface-container-highest border border-outline-variant/25 hover:border-secondary text-left transition-all flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-on-surface truncate">
                              {m.recording_title}
                            </span>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-secondary/15 text-secondary shrink-0">
                              {m.time_formatted}
                            </span>
                          </div>
                          <span className="text-[11px] font-semibold text-primary truncate">
                            Chapter: {m.chapter_title}
                          </span>
                          <p className="text-xs text-on-surface-variant line-clamp-2">
                            {m.snippet}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </AppLayout>
  )
}
