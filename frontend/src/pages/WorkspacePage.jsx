import React, { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { ErrorNote, Loading, PageHeading, SignInPrompt } from '../components/PageParts'
import {
  cancelWorkspaceInvite,
  createWorkspaceInvite,
  deleteWorkspace,
  getRecentJobs,
  getWorkspace,
  removeWorkspaceMember,
  renameWorkspace,
  setWorkspaceRole,
  shareWithWorkspace,
  unshareFromWorkspace,
} from '../api/client'
import { useAuth } from '../context/useAuth'
import { usePlayer } from '../context/usePlayer'
import { errorMessage } from '../utils/errors'
import { BUTTON, FIELD } from '../utils/ui'
import { formatDuration, formatRelativeTime, parseDate } from '../utils/formatters'

function Panel({ title, children }) {
  return (
    <section className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-4 min-w-0">
      <h2 className="font-headline-sm font-bold text-on-surface">{title}</h2>
      {children}
    </section>
  )
}

function Recordings({ workspace, userId, run }) {
  const [mine, setMine] = useState([])
  const [selected, setSelected] = useState('')
  const canShare = workspace.role !== 'viewer'

  useEffect(() => {
    if (!canShare) return
    getRecentJobs()
      .then((data) => setMine((data.jobs || []).filter((job) => job.status === 'done')))
      .catch(() => setMine([]))
  }, [canShare])

  const shared = new Set(workspace.recordings.map((r) => r.job_id))
  const available = mine.filter((job) => !shared.has(job.job_id))

  return (
    <Panel title="Recordings">
      {canShare && available.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => shareWithWorkspace(workspace.workspace_id, selected), 'Recording shared').then(() => setSelected(''))
          }}
          className="flex flex-wrap gap-2"
        >
          <select aria-label="One of your recordings" value={selected} onChange={(e) => setSelected(e.target.value)} className={`${FIELD} flex-1 min-w-0 basis-48`}>
            <option value="">Choose one of your recordings</option>
            {available.map((job) => <option key={job.job_id} value={job.job_id}>{job.title}</option>)}
          </select>
          <button type="submit" disabled={!selected} className={BUTTON.primary}>Share</button>
        </form>
      )}
      {workspace.recordings.length === 0 ? (
        <p className="text-sm text-on-surface-variant">Nothing is shared here yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {workspace.recordings.map((r) => (
            <li key={r.job_id} className="flex items-center gap-2">
              <Link
                to={`/player/${r.job_id}`}
                className="flex-1 min-w-0 p-3 rounded-xl bg-surface-container-high/70 border border-outline-variant/25 hover:border-secondary no-underline flex flex-col gap-0.5 transition-colors"
              >
                <span className="text-sm font-bold text-on-surface break-words">{r.title}</span>
                <span className="text-xs text-on-surface-variant">
                  {r.owner_name} · {formatDuration(r.duration)} · {formatRelativeTime(r.upload_time)}
                </span>
              </Link>
              {(workspace.role === 'owner' || r.user_id === userId) && (
                <button
                  type="button"
                  title="Stop sharing"
                  aria-label={`Stop sharing ${r.title}`}
                  onClick={() => void run(() => unshareFromWorkspace(workspace.workspace_id, r.job_id), 'No longer shared')}
                  className="w-10 h-10 shrink-0 rounded-full text-on-surface-variant hover:text-error hover:bg-red-500/10 flex items-center justify-center"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">link_off</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function Members({ workspace, userId, run, onLeft }) {
  const isOwner = workspace.role === 'owner'

  async function remove(member) {
    const leaving = member.user_id === userId
    const question = leaving
      ? 'Leave this workspace? Your recordings will no longer be shared here.'
      : `Remove ${member.name}? Their recordings will no longer be shared here.`
    if (!window.confirm(question)) return
    if (leaving) await run(() => removeWorkspaceMember(workspace.workspace_id, userId), 'You left the workspace', onLeft)
    else await run(() => removeWorkspaceMember(workspace.workspace_id, member.user_id), `${member.name} was removed`)
  }

  return (
    <Panel title="Members">
      <ul className="flex flex-col divide-y divide-outline-variant/20">
        {workspace.members.map((m) => (
          <li key={m.user_id} className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-col min-w-0">
              <span className="text-sm font-bold text-on-surface break-words">{m.name}{m.user_id === userId && ' (you)'}</span>
              <span className="text-xs text-on-surface-variant break-all">{m.email}</span>
            </span>
            <span className="flex items-center gap-2">
              {isOwner ? (
                <select
                  aria-label={`Role of ${m.name}`}
                  value={m.role}
                  onChange={(e) => void run(() => setWorkspaceRole(workspace.workspace_id, m.user_id, e.target.value), 'Role changed')}
                  className={FIELD}
                >
                  <option value="viewer">Viewer</option>
                  <option value="editor">Editor</option>
                  <option value="owner">Owner</option>
                </select>
              ) : <span className="text-sm text-on-surface-variant capitalize">{m.role}</span>}
              {(isOwner || m.user_id === userId) && (
                <button type="button" onClick={() => void remove(m)} className={BUTTON.danger}>
                  {m.user_id === userId ? 'Leave' : 'Remove'}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Invites({ workspace, run }) {
  const [role, setRole] = useState('viewer')
  const [link, setLink] = useState(null)
  const { showToast } = usePlayer()

  async function create() {
    await run(async () => {
      const invite = await createWorkspaceInvite(workspace.workspace_id, role)
      setLink(`${window.location.origin}/join/${invite.token}`)
    })
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      showToast('Invite link copied')
    } catch {
      showToast('Copying is blocked here. Select the link and copy it.')
    }
  }

  return (
    <Panel title="Invite someone">
      <p className="text-sm text-on-surface-variant">Create a link and send it to one person. It works once and for 7 days.</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Role for the new member" value={role} onChange={(e) => setRole(e.target.value)} className={FIELD}>
          <option value="viewer">Viewer</option>
          <option value="editor">Editor</option>
        </select>
        <button type="button" onClick={() => void create()} className={BUTTON.primary}>Create link</button>
      </div>
      {link && (
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            <input readOnly aria-label="Invite link" value={link} onFocus={(e) => e.target.select()} className={`${FIELD} flex-1 min-w-0 font-mono text-xs`} />
            <button type="button" onClick={() => void copy()} className={BUTTON.quiet}>Copy</button>
          </div>
          <span className="text-xs text-on-surface-variant">Copy it now. It isn’t shown again.</span>
        </div>
      )}
      {workspace.invites.length > 0 && (
        <ul className="flex flex-col gap-2 border-t border-outline-variant/20 pt-3">
          {workspace.invites.map((invite) => (
            <li key={invite.invite_id} className="flex items-center justify-between gap-2 text-sm text-on-surface-variant">
              <span>
                Unused {invite.role} link, until {parseDate(invite.expires_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              </span>
              <button
                type="button"
                onClick={() => void run(() => cancelWorkspaceInvite(workspace.workspace_id, invite.invite_id), 'Invite cancelled')}
                className={BUTTON.danger}
              >
                Cancel
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

export default function WorkspacePage() {
  const { workspaceId } = useParams()
  const navigate = useNavigate()
  const { user, isAuthenticated } = useAuth()
  const { showToast } = usePlayer()
  const [workspace, setWorkspace] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    try {
      setWorkspace(await getWorkspace(workspaceId))
      setError(null)
    } catch (err) {
      setError(errorMessage(err, 'The workspace could not be loaded.'))
    }
  }, [workspaceId])

  useEffect(() => {
    if (isAuthenticated) void load()
  }, [isAuthenticated, load])

  /** Makes a change, then shows the workspace as the server has it now. */
  const run = async (change, message, afterwards = load) => {
    try {
      await change()
      if (message) showToast(message)
    } catch (err) {
      setError(errorMessage(err, 'That did not work. Please try again.'))
      return
    }
    await afterwards()
  }

  const goBack = () => navigate('/workspaces')

  function rename() {
    const name = window.prompt('New name', workspace.name)?.trim()
    if (name && name !== workspace.name) void run(() => renameWorkspace(workspaceId, name), 'Workspace renamed')
  }

  function remove() {
    if (window.confirm(`Delete “${workspace.name}”? Members lose access. The recordings stay with the people who own them.`)) {
      void run(() => deleteWorkspace(workspaceId), 'Workspace deleted', goBack)
    }
  }

  return (
    <AppLayout subtitle="Workspace">
      <div className="flex flex-col w-full px-4 sm:px-6 pt-4 pb-36 gap-5">
        <Link to="/workspaces" className="text-sm text-primary w-fit">All workspaces</Link>
        {!isAuthenticated && <SignInPrompt>Sign in to open this workspace.</SignInPrompt>}
        {error && <ErrorNote onRetry={workspace ? null : load}>{error}</ErrorNote>}
        {isAuthenticated && !workspace && !error && <Loading>Loading the workspace</Loading>}
        {workspace && (
          <>
            <PageHeading
              icon="groups"
              eyebrow="Workspace"
              title={workspace.name}
              actions={
                <>
                  <Link to={`/ask?workspace=${workspaceId}`} className={`${BUTTON.quiet} no-underline`}>Ask these recordings</Link>
                  {workspace.role === 'owner' && (
                    <>
                      <button type="button" onClick={rename} className={BUTTON.quiet}>Rename</button>
                      <button type="button" onClick={remove} className={BUTTON.danger}>Delete</button>
                    </>
                  )}
                </>
              }
            />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              <Recordings workspace={workspace} userId={user?.user_id} run={run} />
              <div className="flex flex-col gap-5 min-w-0">
                <Members workspace={workspace} userId={user?.user_id} run={run} onLeft={goBack} />
                {workspace.role === 'owner' && <Invites workspace={workspace} run={run} />}
              </div>
            </div>
          </>
        )}
      </div>
    </AppLayout>
  )
}
