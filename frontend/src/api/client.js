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

export const getResults = async (jobId, { redact = false } = {}) => {
  const res = await api.get(`/results/${jobId}`, {
    params: redact ? { redact: true } : undefined,
  })
  return res.data
}

export const getAudioUrl = (jobId) => {
  const base = `/api/v1/media/${jobId}`
  const token = localStorage.getItem('echotag_token')
  return token ? `${base}?token=${encodeURIComponent(token)}` : base
}

export const getExportUrl = (jobId, format, { shareToken, redact = false } = {}) => {
  const base = `/api/v1/export/${jobId}/${format}`
  const params = new URLSearchParams()
  if (shareToken) {
    params.set('share_token', shareToken)
  } else {
    const token = localStorage.getItem('echotag_token')
    if (token) {
      params.set('token', token)
    }
  }
  if (redact) {
    params.set('redact', 'true')
  }
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

export const importUrlAudio = async (url, options = null, force = false) => {
  const res = await api.post('/import-url', { url, options, force })
  return res.data
}

export const getJobEventsUrl = (jobId) => {
  const base = `/api/v1/jobs/${jobId}/events`
  const token = localStorage.getItem('echotag_token')
  return token ? `${base}?token=${encodeURIComponent(token)}` : base
}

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

export const getSharedRecording = async (token, { redact = false } = {}) => {
  const res = await api.get(`/shared/${token}`, {
    params: redact ? { redact: true } : undefined,
  })
  return res.data
}

export const getSharedAudioUrl = (token) => `/api/v1/shared/${token}/audio`

export const updateChapters = async (jobId, chaptersOrPayload) => {
  const payload = Array.isArray(chaptersOrPayload)
    ? { action: 'replace', chapters: chaptersOrPayload }
    : chaptersOrPayload
  const res = await api.put(`/jobs/${jobId}/chapters`, payload)
  return res.data
}

export const getChapterThumbnailUrl = (jobId, chapterId, { shareToken } = {}) => {
  if (!jobId || !chapterId) return null
  const base = `/api/v1/jobs/${encodeURIComponent(jobId)}/chapters/${encodeURIComponent(chapterId)}/thumbnail`
  if (shareToken) {
    return `${base}?share_token=${encodeURIComponent(shareToken)}`
  }
  const token = localStorage.getItem('echotag_token')
  return token ? `${base}?token=${encodeURIComponent(token)}` : base
}

export const getEvaluationMetrics = async () => {
  const res = await api.get('/evaluation')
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

export const askQuestion = async (jobId, question, speaker = null) => {
  const payload = speaker ? { question, speaker } : { question }
  const res = await api.post(`/jobs/${jobId}/ask`, payload)
  return res.data
}

export const regenerateStudyGuide = async (jobId) => {
  const res = await api.post(`/jobs/${jobId}/study-guide`)
  return res.data
}

export const generateJobLens = async (jobId, lens, chapterIds = null) => {
  const body = chapterIds ? { chapter_ids: chapterIds } : undefined
  const res = await api.post(`/jobs/${jobId}/lens/${lens}/generate`, body)
  return res.data
}

export const getJobLens = async (jobId, lens) => {
  const res = await api.get(`/jobs/${jobId}/lens/${lens}`)
  return res.data
}

export const setJobLens = async (jobId, lens) => {
  const res = await api.put(`/jobs/${jobId}/lens`, { lens })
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

// ── Knowledge Layer API (Phase 6) ────────────────────────────
export const getEntities = async () => {
  const res = await api.get('/entities')
  return res.data
}

export const getEntityMentions = async (entityType, value) => {
  const res = await api.get(`/entities/${encodeURIComponent(entityType)}/${encodeURIComponent(value)}`)
  return res.data
}

export const getRelatedChapters = async (jobId, chapterId, limit = 5) => {
  const res = await api.get(`/jobs/${jobId}/chapters/${encodeURIComponent(chapterId)}/related`, {
    params: { limit },
  })
  return res.data
}

export const getVocabulary = async () => {
  const res = await api.get('/vocabulary')
  return res.data
}

export const addVocabularyTerm = async (term, category = 'General') => {
  const res = await api.post('/vocabulary', { term, category })
  return res.data
}

export const deleteVocabularyTerm = async (termId) => {
  const res = await api.delete(`/vocabulary/${encodeURIComponent(termId)}`)
  return res.data
}

export const getJobSummaryVariant = async (jobId, length = 'tldr', lang = 'en') => {
  const res = await api.get(`/jobs/${jobId}/summary`, { params: { length, lang } })
  return res.data
}

// ── Clips, Playlists & Compare API (Phase 7) ─────────────────
export const downloadJobClip = async (jobId, start, end, format = 'audio') => {
  const res = await api.post(
    `/jobs/${jobId}/clips`,
    { start, end, format },
    { responseType: 'blob' }
  )
  const disp = res.headers?.['content-disposition'] || ''
  const match = disp.match(/filename="?([^"]+)"?/i)
  const ext = format === 'video' ? 'mp4' : 'mp3'
  const filename = match ? match[1] : `clip_${Math.floor(start)}s_${Math.floor(end)}s.${ext}`
  return { blob: res.data, filename }
}

export const createPlaylist = async (query, title = null, limit = 10) => {
  const res = await api.post('/playlists', { query, title, limit })
  return res.data
}

export const listPlaylists = async () => {
  const res = await api.get('/playlists')
  return res.data
}

export const deletePlaylist = async (playlistId) => {
  const res = await api.delete(`/playlists/${encodeURIComponent(playlistId)}`)
  return res.data
}

export const compareRecordings = async (a, b) => {
  const res = await api.post('/compare', { a, b })
  return res.data
}

// ── Automation & Integrations API (Phase 9) ──────────────────
export const listApiKeys = async () => {
  const res = await api.get('/api-keys')
  return res.data
}

export const createApiKey = async ({ name, scopes = ['read', 'write'], rateLimitPerMin = null }) => {
  const payload = { name, scopes }
  if (rateLimitPerMin) payload.rate_limit_per_min = Number(rateLimitPerMin)
  const res = await api.post('/api-keys', payload)
  return res.data
}

export const revokeApiKey = async (keyId) => {
  const res = await api.delete(`/api-keys/${encodeURIComponent(keyId)}`)
  return res.data
}

export const listWebhooks = async () => {
  const res = await api.get('/webhooks')
  return res.data
}

export const createWebhook = async ({ url, events = ['job.completed', 'job.failed'], secret = null }) => {
  const payload = { url, events }
  if (secret) payload.secret = secret
  const res = await api.post('/webhooks', payload)
  return res.data
}

export const deleteWebhook = async (webhookId) => {
  const res = await api.delete(`/webhooks/${encodeURIComponent(webhookId)}`)
  return res.data
}

export const getWebhookDeliveries = async (webhookId) => {
  const res = await api.get(`/webhooks/${encodeURIComponent(webhookId)}/deliveries`)
  return res.data
}

export const testWebhook = async (webhookId) => {
  const res = await api.post(`/webhooks/${encodeURIComponent(webhookId)}/test`)
  return res.data
}

export const listSubscriptions = async () => {
  const res = await api.get('/subscriptions')
  return res.data
}

export const createSubscription = async ({ feedUrl, title = null, outputLens = 'podcast', autoGenerateLens = true }) => {
  const res = await api.post('/subscriptions', {
    feed_url: feedUrl,
    title: title || undefined,
    output_lens: outputLens,
    auto_generate_lens: autoGenerateLens,
  })
  return res.data
}

export const deleteSubscription = async (subId) => {
  const res = await api.delete(`/subscriptions/${encodeURIComponent(subId)}`)
  return res.data
}

export const checkSubscriptionNow = async (subId) => {
  const res = await api.post(`/subscriptions/${encodeURIComponent(subId)}/check`)
  return res.data
}

export const getIntegrationsSettings = async () => {
  const res = await api.get('/integrations')
  return res.data
}

export const updateIntegrationsSettings = async (payload) => {
  const res = await api.put('/integrations', payload)
  return res.data
}

export const testIntegration = async (provider) => {
  const res = await api.post(`/integrations/test/${encodeURIComponent(provider)}`)
  return res.data
}

export const pushJobToIntegration = async (jobId, provider) => {
  const res = await api.post(`/jobs/${encodeURIComponent(jobId)}/integrations/${encodeURIComponent(provider)}`)
  return res.data
}

export default api
