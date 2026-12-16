import { createContext } from 'react'
import type { AuthResponse, User } from '../types/api'

export interface AuthContextValue {
  user: User | null
  token: string | null
  isAuthenticated: boolean
  isLoading: boolean
  login: (email: string, password: string, totpCode?: string) => Promise<AuthResponse>
  signup: (name: string, email: string, password: string) => Promise<AuthResponse>
  loginDemoAccount: () => Promise<AuthResponse>
  logout: () => Promise<void>
  logoutEverywhere: () => Promise<void>
  updateUser: (updatedFields: Partial<User>) => void
  updateProfileName: (newName: string) => Promise<User>
}

export const AuthContext = createContext<AuthContextValue | null>(null)
