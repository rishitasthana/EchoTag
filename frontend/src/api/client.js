import axios from 'axios'

const api = axios.create({
  baseURL: '/api/v1',
  timeout: 600000, // 10 minutes
})

// Attach Authorization header automatically if token exists in localStorage
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('echotag_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export const uploadAudio = async (file, options = null, onUploadProgress = null) => {
  const formData = new FormData()
  formData.append('file', file)
  if (options) {
    formData.append('options', JSON.stringify(options))
  }
  const res = await api.post('/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 0, // unlimited timeout for file uploads
    onUploadProgress,
  })
  return res.data
}

export const getStatus = async (jobId) => {
  const res = await api.get(`/status/${jobId}`)
  return res.data
}

export const getResults = async (jobId) => {
  const res = await api.get(`/results/${jobId}`)
  return res.data
}

export const getAudioUrl = (jobId) => `/api/v1/audio/${jobId}`

export const getExportUrl = (jobId, format) => `/api/v1/export/${jobId}/${format}`

export const importUrlAudio = async (url, options = null, force = false) => {
  const res = await api.post('/import-url', { url, options, force })
  return res.data
}

export const getJobEventsUrl = (jobId) => `/api/v1/jobs/${jobId}/events`

export const updateTitle = async (jobId, title) => {
  const res = await api.put(`/jobs/${jobId}/title`, { title })
  return res.data
}

export const updateActionItem = async (jobId, idx, done) => {
  const res = await api.put(`/jobs/${jobId}/action-items/${idx}`, { done })
  return res.data
}

export const shareJob = async (jobId) => {
  const res = await api.post(`/jobs/${jobId}/share`)
  return res.data
}

export const getSharedRecording = async (token) => {
  const res = await api.get(`/shared/${token}`)
  return res.data
}

export const getSharedAudioUrl = (token) => `/api/v1/shared/${token}/audio`

export const updateChapters = async (jobId, chapters) => {
  const res = await api.put(`/chapters/${jobId}`, { chapters })
  return res.data
}

export const getRecentJobs = async () => {
  const res = await api.get('/jobs')
  return res.data
}

export const deleteJob = async (jobId) => {
  const res = await api.delete(`/jobs/${jobId}`)
  return res.data
}

export const retryJob = async (jobId) => {
  const res = await api.post(`/jobs/${jobId}/retry`)
  return res.data
}

export const askQuestion = async (jobId, question) => {
  const res = await api.post(`/jobs/${jobId}/ask`, { question })
  return res.data
}

export const searchRecordings = async (query) => {
  const res = await api.get('/search', { params: { q: query } })
  return res.data
}

export const updateTranscript = async (jobId, transcript) => {
  const res = await api.put(`/jobs/${jobId}/transcript`, { transcript })
  return res.data
}

export const renameSpeaker = async (jobId, oldSpeaker, newSpeaker) => {
  const res = await api.put(`/jobs/${jobId}/speakers`, {
    old_speaker: oldSpeaker,
    new_speaker: newSpeaker,
  })
  return res.data
}

// ── Authentication API ───────────────────────────────────────
export const loginUser = async (email, password) => {
  const res = await api.post('/auth/login', { email, password })
  return res.data
}

export const signupUser = async (name, email, password) => {
  const res = await api.post('/auth/signup', { name, email, password })
  return res.data
}

export const updateProgress = async (jobId, position) => {
  const res = await api.put(`/jobs/${jobId}/progress`, { position })
  return res.data
}

export const updateProfile = async (name) => {
  const res = await api.put('/auth/me', { name })
  return res.data
}

export const getMe = async () => {
  const res = await api.get('/auth/me')
  return res.data
}

export const demoLogin = async () => {
  const res = await api.post('/auth/demo')
  return res.data
}

export default api
