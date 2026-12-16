import { useState, useEffect, useCallback, type ReactNode } from 'react'
import { isAxiosError } from 'axios'
import { getMe, loginUser, signupUser, demoLogin, updateProfile } from '../api/client'
import type { AuthResponse, User } from '../types/api'
import { AuthContext, type AuthContextValue } from './AuthContextInstance'
import { clearOfflineRecordings } from '../utils/offlineCache'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('echotag_token') || null)
  const [user, setUser] = useState<User | null>(() => {
    const cached = localStorage.getItem('echotag_user_obj')
    if (cached) {
      try {
        return JSON.parse(cached) as User
      } catch {
        return null
      }
    }
    return null
  })
  const [isLoading, setIsLoading] = useState<boolean>(true)

  // Verify and refresh user info on initial load
  useEffect(() => {
    async function loadUser(): Promise<void> {
      if (!token) {
        setIsLoading(false)
        return
      }
      try {
        const userData = await getMe()
        setUser(userData)
        localStorage.setItem('echotag_user_obj', JSON.stringify(userData))
        if (userData.name) {
          localStorage.setItem('echotag_user', userData.name)
        }
      } catch (err) {
        console.warn('Session expired or invalid token:', err)
        // If 401, clear session
        if (isAxiosError(err) && err.response?.status === 401) {
          setToken(null)
          setUser(null)
          localStorage.removeItem('echotag_token')
          localStorage.removeItem('echotag_user_obj')
        }
      } finally {
        setIsLoading(false)
      }
    }
    void loadUser()
  }, [token])

  const setAuthSession = useCallback((authData: AuthResponse) => {
    const { access_token, user: userData } = authData
    setToken(access_token)
    setUser(userData)
    localStorage.setItem('echotag_token', access_token)
    localStorage.setItem('echotag_user_obj', JSON.stringify(userData))
    if (userData?.name) {
      localStorage.setItem('echotag_user', userData.name)
    }
  }, [])

  const login = useCallback(
    async (email: string, password: string): Promise<AuthResponse> => {
      const data = await loginUser(email, password)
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

  const logout = useCallback(() => {
    setToken(null)
    setUser(null)
    localStorage.removeItem('echotag_token')
    localStorage.removeItem('echotag_user_obj')
    localStorage.removeItem('echotag_user')
    clearOfflineRecordings()
  }, [])

  const updateUser = useCallback((updatedFields: Partial<User>) => {
    setUser((prev) => {
      const next = { ...(prev ?? {}), ...updatedFields } as User
      localStorage.setItem('echotag_user_obj', JSON.stringify(next))
      if (next.name) {
        localStorage.setItem('echotag_user', next.name)
      }
      return next
    })
  }, [])

  const updateProfileName = useCallback(async (newName: string): Promise<User> => {
    const updated = await updateProfile(newName)
    setUser(updated)
    localStorage.setItem('echotag_user_obj', JSON.stringify(updated))
    if (updated.name) {
      localStorage.setItem('echotag_user', updated.name)
    }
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
    updateUser,
    updateProfileName,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
