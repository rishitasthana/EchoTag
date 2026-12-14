import React, { useState, useEffect, useCallback } from 'react'
import { getMe, loginUser, signupUser, demoLogin, updateProfile } from '../api/client'
import { AuthContext } from './AuthContextInstance'
import { clearOfflineRecordings } from '../utils/offlineCache'

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('echotag_token') || null)
  const [user, setUser] = useState(() => {
    const cached = localStorage.getItem('echotag_user_obj')
    if (cached) {
      try {
        return JSON.parse(cached)
      } catch {
        return null
      }
    }
    return null
  })
  const [isLoading, setIsLoading] = useState(true)

  // Verify and refresh user info on initial load
  useEffect(() => {
    async function loadUser() {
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
        if (err.response?.status === 401) {
          setToken(null)
          setUser(null)
          localStorage.removeItem('echotag_token')
          localStorage.removeItem('echotag_user_obj')
        }
      } finally {
        setIsLoading(false)
      }
    }
    loadUser()
  }, [token])

  const setAuthSession = useCallback((authData) => {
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
    async (email, password) => {
      const data = await loginUser(email, password)
      setAuthSession(data)
      return data
    },
    [setAuthSession]
  )

  const signup = useCallback(
    async (name, email, password) => {
      const data = await signupUser(name, email, password)
      setAuthSession(data)
      return data
    },
    [setAuthSession]
  )

  const loginDemoAccount = useCallback(async () => {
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

  const updateUser = useCallback((updatedFields) => {
    setUser((prev) => {
      const next = { ...prev, ...updatedFields }
      localStorage.setItem('echotag_user_obj', JSON.stringify(next))
      if (next.name) {
        localStorage.setItem('echotag_user', next.name)
      }
      return next
    })
  }, [])

  const updateProfileName = useCallback(async (newName) => {
    const updated = await updateProfile(newName)
    setUser(updated)
    localStorage.setItem('echotag_user_obj', JSON.stringify(updated))
    if (updated.name) {
      localStorage.setItem('echotag_user', updated.name)
    }
    return updated
  }, [])

  const value = {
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
