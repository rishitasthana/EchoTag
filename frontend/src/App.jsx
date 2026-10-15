import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { PlayerProvider } from './context/PlayerContext'
import HomePage from './pages/HomePage'
import ExplorePage from './pages/ExplorePage'
import UploadPage from './pages/UploadPage'
import PlayerPage from './pages/PlayerPage'
import AuthPage from './pages/AuthPage'
import './styles/index.css'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <PlayerProvider>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/explore" element={<ExplorePage />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/player/:jobId" element={<PlayerPage />} />
            <Route path="/shared/:token" element={<PlayerPage isSharedView={true} />} />
            <Route path="/login" element={<AuthPage />} />
            <Route path="/signup" element={<AuthPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </PlayerProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
