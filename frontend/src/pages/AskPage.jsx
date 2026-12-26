import React, { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { ErrorNote, Loading, PageHeading, SignInPrompt } from '../components/PageParts'
import { askLibrary, getWorkspaces } from '../api/client'
import { useAuth } from '../context/useAuth'
import { errorMessage } from '../utils/errors'
import { BUTTON, FIELD } from '../utils/ui'

const ENGINES = { gemini: 'Written by Gemini', openai: 'Written by OpenAI', local: 'Best matching quotes' }

function momentLink(citation) {
  return `/player/${citation.job_id}?tab=transcript&t=${Math.floor(citation.start)}`
}

/** Turns each [n] in the answer into a link to that source. */
function AnswerText({ text, citations }) {
  return text.split(/(\[\d+\])/).map((part, i) => {
    const citation = citations.find((c) => part === `[${c.number}]`)
    if (!citation) return <React.Fragment key={i}>{part}</React.Fragment>
    return (
      <Link
        key={i}
        to={momentLink(citation)}
        aria-label={`Source ${citation.number}: ${citation.recording_title} at ${citation.time_formatted}`}
        className="mx-0.5 px-1.5 py-0.5 rounded bg-primary/20 text-primary font-mono text-xs font-bold no-underline hover:bg-primary/35"
      >
        {citation.number}
      </Link>
    )
  })
}

function Answer({ entry }) {
  const { question, workspaceName, result } = entry
  // Without a writing model the server's answer is only the quotes, which are listed below anyway
  const quotesOnly = result.engine === 'local' && result.citations.length > 0
  return (
    <article className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-4">
      <h2 className="font-headline-sm font-bold text-on-surface">{question}</h2>
      <p className="text-[15px] leading-relaxed text-on-surface whitespace-pre-line">
        {quotesOnly
          ? 'These moments in your recordings match your question best.'
          : <AnswerText text={result.answer} citations={result.citations} />}
      </p>
      {result.citations.length > 0 && (
        <ol className="flex flex-col gap-2">
          {result.citations.map((c) => (
            <li key={c.number}>
              <Link
                to={momentLink(c)}
                className="p-3 rounded-xl bg-surface-container-high/70 border border-outline-variant/25 hover:border-secondary no-underline flex items-start gap-3 transition-colors"
              >
                <span className="font-mono text-xs font-bold text-primary pt-0.5 w-4 shrink-0">{c.number}</span>
                <span className="flex flex-col gap-1 min-w-0 flex-1">
                  <span className="text-sm text-on-surface">“{c.snippet}”</span>
                  <span className="text-xs text-on-surface-variant break-words">
                    {[c.speaker, c.recording_title, c.chapter_title].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-xs text-secondary shrink-0">
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">play_arrow</span>
                  {c.time_formatted}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-on-surface-variant">
        {result.citations.length > 0 && `${ENGINES[result.engine] || result.engine} · `}
        {result.recordings_searched === 1 ? '1 recording searched' : `${result.recordings_searched} recordings searched`}
        {workspaceName && ` in ${workspaceName}`}
      </p>
    </article>
  )
}

export default function AskPage() {
  const { isAuthenticated } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const workspaceId = searchParams.get('workspace') || ''
  const [workspaces, setWorkspaces] = useState([])
  const [question, setQuestion] = useState('')
  const [entries, setEntries] = useState([])
  const [isAsking, setIsAsking] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!isAuthenticated) return
    // Without the list, questions still work across everything.
    getWorkspaces().then(setWorkspaces).catch(() => setWorkspaces([]))
  }, [isAuthenticated])

  async function ask() {
    const text = question.trim()
    if (text.length < 3 || isAsking) return
    setIsAsking(true)
    setError(null)
    try {
      const result = await askLibrary(text, workspaceId || null)
      const workspaceName = workspaces.find((w) => w.workspace_id === workspaceId)?.name
      setEntries((previous) => [{ id: Date.now(), question: text, workspaceName, result }, ...previous])
      setQuestion('')
    } catch (err) {
      setError(errorMessage(err, 'The question could not be answered. Check that the server is running.'))
    } finally {
      setIsAsking(false)
    }
  }

  return (
    <AppLayout subtitle="Ask">
      <div className="flex flex-col w-full max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-36 gap-5">
        <PageHeading icon="forum" eyebrow="Ask your library" title="Ask all your recordings">
          The answer links to the exact moment in each recording it comes from.
        </PageHeading>
        {!isAuthenticated ? (
          <SignInPrompt>Sign in to ask questions about your recordings.</SignInPrompt>
        ) : (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void ask()
              }}
              className="flex flex-col gap-3"
            >
              <textarea
                aria-label="Your question"
                rows={2}
                maxLength={500}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void ask()
                  }
                }}
                placeholder="What did we decide about the launch date?"
                className={`${FIELD} w-full py-3 text-base resize-y`}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                {workspaces.length > 0 ? (
                  <select
                    aria-label="Where to look"
                    value={workspaceId}
                    onChange={(e) => setSearchParams(e.target.value ? { workspace: e.target.value } : {}, { replace: true })}
                    className={`${FIELD} max-w-full`}
                  >
                    <option value="">Everything I can see</option>
                    {workspaces.map((w) => (
                      <option key={w.workspace_id} value={w.workspace_id}>{w.name}</option>
                    ))}
                  </select>
                ) : <span />}
                <button type="submit" disabled={question.trim().length < 3 || isAsking} className={BUTTON.primary}>
                  Ask
                </button>
              </div>
            </form>
            {error && <ErrorNote>{error}</ErrorNote>}
            {isAsking && <Loading>Searching your recordings. The first question can take a little longer.</Loading>}
            <div aria-live="polite" className="flex flex-col gap-4">
              {entries.map((entry) => <Answer key={entry.id} entry={entry} />)}
            </div>
          </>
        )}
      </div>
    </AppLayout>
  )
}
