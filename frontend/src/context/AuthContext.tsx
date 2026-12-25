import { useState, useEffect, useCallback, type ReactNode } from 'react'
import {
  clearAccessToken,
  demoLogin,
  getAccessToken,
  getCsrfTokenFromCookie,
  loginUser,
  logoutAllSessions,
  logoutUser,
  refreshSession,
  setAccessToken,
  signupUser,
  updateProfile,
} from '../api/client'
import type { AuthResponse, User } from '../types/api'
import { AuthContext, type AuthContextValue } from './AuthContextInstance'
import { clearOfflineRecordings } from '../utils/offlineCache'

function scrubLegacyAuthStorage(): void {
  try {
    localStorage.removeItem('echotag_token')
    localStorage.removeItem('echotag_user_obj')
    localStorage.removeItem('echotag_user')
  } catch {
    // Ignore storage errors in restricted browsing contexts
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)

  // Silently exchange the HttpOnly refresh cookie for an in-memory access token on boot
  useEffect(() => {
    scrubLegacyAuthStorage()
    let active = true
    async function restoreSession(): Promise<void> {
      const hasCsrfCookie = Boolean(getCsrfTokenFromCookie())
      const online = typeof navigator === 'undefined' || navigator.onLine !== false
      if (!hasCsrfCookie || !online) {
        clearAccessToken()
        setToken(null)
        setUser(null)
        if (active) setIsLoading(false)
        return
      }
      try {
        const refreshed = await refreshSession()
        if (!active) return
        if (refreshed?.access_token && refreshed.user) {
          setAccessToken(refreshed.access_token)
          setToken(refreshed.access_token)
          setUser(refreshed.user)
        } else {
          clearAccessToken()
          setToken(null)
          setUser(null)
        }
      } finally {
        if (active) setIsLoading(false)
      }
    }
    void restoreSession()
    const handleOnline = () => {
      if (!getAccessToken() && Boolean(getCsrfTokenFromCookie())) {
        void restoreSession()
      }
    }
    window.addEventListener('online', handleOnline)
    return () => {
      active = false
      window.removeEventListener('online', handleOnline)
    }
  }, [])

  const setAuthSession = useCallback((authData: AuthResponse) => {
    scrubLegacyAuthStorage()
    const { access_token, user: userData } = authData
    setAccessToken(access_token)
    setToken(access_token)
    setUser(userData)
  }, [])

  const login = useCallback(
    async (email: string, password: string, totpCode?: string): Promise<AuthResponse> => {
      const data = await loginUser(email, password, totpCode)
      setAuthSession(data)
      return data
    },
    [setAuthSession]
  )

  const signup = useCallback(
    async (name: string, email: string, password: string): Promise<AuthResponse> => {
      const data = await signupUser(name, email, password)
      setAuthSession(data)
      return data
    },
    [setAuthSession]
  )

  const loginDemoAccount = useCallback(async (): Promise<AuthResponse> => {
    const data = await demoLogin()
    setAuthSession(data)
    return data
  }, [setAuthSession])

  const clearLocalAuthState = useCallback(() => {
    clearAccessToken()
    setToken(null)
    setUser(null)
    scrubLegacyAuthStorage()
    clearOfflineRecordings()
  }, [])

  const logout = useCallback(async (): Promise<void> => {
    clearLocalAuthState()
    try {
      await logoutUser()
    } catch {
      // Clear local session state even if network call fails
    }
  }, [clearLocalAuthState])

  const logoutEverywhere = useCallback(async (): Promise<void> => {
    try {
      await logoutAllSessions()
    } finally {
      clearLocalAuthState()
    }
  }, [clearLocalAuthState])

  const updateUser = useCallback((updatedFields: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return prev
      return { ...prev, ...updatedFields }
    })
  }, [])

  const updateProfileName = useCallback(async (newName: string): Promise<User> => {
    const updated = await updateProfile(newName)
    setUser(updated)
    return updated
  }, [])

  const value: AuthContextValue = {
    user,
    token,
    isAuthenticated: !!token && !!user,
    isLoading,
    login,
    signup,
    loginDemoAccount,
    logout,
    logoutEverywhere,
    updateUser,
    updateProfileName,
  }

  return (
    <AuthContext.Provider value={value}>
      {isLoading ? <div className="min-h-screen bg-surface" aria-busy="true" /> : children}
    </AuthContext.Provider>
  )
}
