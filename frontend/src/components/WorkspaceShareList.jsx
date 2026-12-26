import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getWorkspaces, shareWithWorkspace, unshareFromWorkspace } from '../api/client'
import { errorMessage } from '../utils/errors'

/** The part of the share menu that puts a recording in the user's workspaces. */
export default function WorkspaceShareList({ jobId, sharedWith, onChange, showToast }) {
  const [workspaces, setWorkspaces] = useState(null)
  const [busyId, setBusyId] = useState(null)

  useEffect(() => {
    getWorkspaces()
      .then((all) => setWorkspaces(all.filter((w) => w.role !== 'viewer')))
      .catch(() => setWorkspaces([]))
  }, [])

  async function toggle(workspace) {
    const isShared = sharedWith.includes(workspace.workspace_id)
    setBusyId(workspace.workspace_id)
    try {
      if (isShared) await unshareFromWorkspace(workspace.workspace_id, jobId)
      else await shareWithWorkspace(workspace.workspace_id, jobId)
      onChange(isShared
        ? sharedWith.filter((id) => id !== workspace.workspace_id)
        : [...sharedWith, workspace.workspace_id])
      showToast(isShared ? `No longer shared with ${workspace.name}` : `Shared with ${workspace.name}`)
    } catch (err) {
      showToast(errorMessage(err, 'Sharing did not work. Please try again.'))
    } finally {
      setBusyId(null)
    }
  }

  if (!workspaces) return null
  return (
    <div className="border-t border-outline-variant/20 mt-0.5 pt-1.5 flex flex-col max-h-56 overflow-y-auto">
      <span className="px-3 py-1 text-[11px] text-on-surface-variant">Workspaces</span>
      {workspaces.map((w) => (
        <label key={w.workspace_id} className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container-high cursor-pointer">
          <input
            type="checkbox"
            checked={sharedWith.includes(w.workspace_id)}
            disabled={busyId !== null}
            onChange={() => void toggle(w)}
            className="accent-secondary"
          />
          <span className="truncate">{w.name}</span>
        </label>
      ))}
      {workspaces.length === 0 && (
        <Link to="/workspaces" className="px-3 py-2 rounded-lg text-xs text-primary hover:bg-surface-container-high">Create a workspace</Link>
      )}
    </div>
  )
}
