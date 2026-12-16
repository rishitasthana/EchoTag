import { createContext } from 'react'
import type { Chapter, TranscriptSegment } from '../types/api'

export interface TrackMeta {
  title?: string
  filename?: string
  chapters?: Chapter[]
  transcript?: TranscriptSegment[]
  cover_art?: string | null
  [key: string]: unknown
}

export interface PlayerContextValue {
  currentJobId: string | null
  isPlaying: boolean
  currentTime: number
  duration: number
  playbackRate: number
  volume: number
  isMuted: boolean
  trackMeta: TrackMeta | null
  toastMessage: string | null
  loadTrack: (jobId: string, fallbackMeta?: TrackMeta) => Promise<void>
  togglePlay: () => void
  seek: (time: number) => void
  setPlaybackRate: (rate: number) => void
  setVolume: (newVol: number) => void
  toggleMute: () => void
  showToast: (msg: string) => void
}

export const PlayerContext = createContext<PlayerContextValue | null>(null)
