import React, { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { ErrorNote, Loading, SignInPrompt } from '../components/PageParts'
import { acceptWorkspaceInvite, getWorkspaceInvite } from '../api/client'
import { useAuth } from '../context/useAuth'
import { errorMessage } from '../utils/errors'
import { BUTTON } from '../utils/ui'

const ABILITIES = {
  viewer: 'As a viewer you can watch, search and export the shared recordings.',
  editor: 'As an editor you can watch and change the shared recordings, and share your own.',
}

export default function JoinPage() {
  const { token } = useParams()
  const navigate = useNavigate()
  const { user, isAuthenticated } = useAuth()
  const [invite, setInvite] = useState(null)
  const [isJoining, setIsJoining] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!isAuthenticated) return
    getWorkspaceInvite(token)
      .then(setInvite)
      .catch((err) => setError(errorMessage(err, 'The invite could not be checked. Please try again.')))
  }, [isAuthenticated, token])

  async function join() {
    setIsJoining(true)
    setError(null)
    try {
      const workspace = await acceptWorkspaceInvite(token)
      navigate(`/workspaces/${workspace.workspace_id}`, { replace: true })
    } catch (err) {
      setError(errorMessage(err, 'You could not be added. Please try again.'))
      setIsJoining(false)
    }
  }

  return (
    <AppLayout subtitle="Invite">
      <div className="flex flex-col w-full max-w-lg mx-auto px-4 sm:px-6 pt-10 pb-36 gap-4">
        {!isAuthenticated && <SignInPrompt>You were invited to a workspace. Sign in or create an account to see it.</SignInPrompt>}
        {isAuthenticated && !invite && !error && <Loading>Checking the invite</Loading>}
        {invite && (
          <div className="p-6 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col items-start gap-3">
            <h1 className="font-headline-lg text-2xl font-extrabold text-on-surface break-words">
              {invite.already_member ? `You are already in ${invite.workspace_name}` : `Join ${invite.workspace_name}`}
            </h1>
            {invite.already_member ? (
              <button type="button" onClick={() => navigate(`/workspaces/${invite.workspace_id}`)} className={BUTTON.primary}>Open workspace</button>
            ) : (
              <>
                <p className="text-sm text-on-surface-variant">{ABILITIES[invite.role]}</p>
                <p className="text-sm text-on-surface-variant">Members will see your name and {user?.email}.</p>
                <button type="button" onClick={() => void join()} disabled={isJoining} className={BUTTON.primary}>Join workspace</button>
              </>
            )}
          </div>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </AppLayout>
  )
}
