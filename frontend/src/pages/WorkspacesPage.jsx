import React, { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { ErrorNote, Loading, PageHeading, SignInPrompt } from '../components/PageParts'
import { createWorkspace, getWorkspaces } from '../api/client'
import { useAuth } from '../context/useAuth'
import { errorMessage } from '../utils/errors'
import { BUTTON, FIELD } from '../utils/ui'
import { count } from '../utils/formatters'

export default function WorkspacesPage() {
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const [workspaces, setWorkspaces] = useState(null)
  const [name, setName] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setWorkspaces(await getWorkspaces())
    } catch (err) {
      setError(errorMessage(err, 'Your workspaces could not be loaded.'))
    }
  }, [])

  useEffect(() => {
    if (isAuthenticated) void load()
  }, [isAuthenticated, load])

  async function create(e) {
    e.preventDefault()
    setIsCreating(true)
    setError(null)
    try {
      const created = await createWorkspace(name.trim())
      navigate(`/workspaces/${created.workspace_id}`)
    } catch (err) {
      setError(errorMessage(err, 'The workspace could not be created.'))
      setIsCreating(false)
    }
  }

  return (
    <AppLayout subtitle="Workspaces">
      <div className="flex flex-col w-full max-w-4xl mx-auto px-4 sm:px-6 pt-4 pb-36 gap-5">
        <PageHeading icon="groups" eyebrow="Teams" title="Workspaces">
          Share recordings with a group. Everyone gets a role: viewers can watch, search and export, editors can also make changes.
        </PageHeading>
        {!isAuthenticated ? (
          <SignInPrompt>Sign in to share recordings with a team.</SignInPrompt>
        ) : (
          <>
            <form onSubmit={create} className="flex flex-wrap gap-2">
              <input
                aria-label="Name of the new workspace"
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name, such as Design team"
                className={`${FIELD} flex-1 min-w-[200px]`}
              />
              <button type="submit" disabled={!name.trim() || isCreating} className={BUTTON.primary}>Create workspace</button>
            </form>
            {error && <ErrorNote onRetry={workspaces ? null : load}>{error}</ErrorNote>}
            {!workspaces && !error && <Loading>Loading your workspaces</Loading>}
            {workspaces?.length === 0 && (
              <p className="text-sm text-on-surface-variant">You are not in a workspace yet. Create one, or open an invite link someone sent you.</p>
            )}
            {workspaces?.length > 0 && (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {workspaces.map((w) => (
                  <li key={w.workspace_id}>
                    <Link
                      to={`/workspaces/${w.workspace_id}`}
                      className="h-full p-4 rounded-2xl bg-surface-container border border-outline-variant/30 hover:border-primary no-underline flex flex-col gap-1 transition-colors"
                    >
                      <span className="font-headline-sm font-bold text-on-surface break-words">{w.name}</span>
                      <span className="text-sm text-on-surface-variant">
                        {count(w.members_count, 'member')} · {count(w.recordings_count, 'recording')} · you are {w.role === 'viewer' ? 'a' : 'an'} {w.role}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </AppLayout>
  )
}
