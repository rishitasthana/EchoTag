import axios, { type AxiosProgressEvent, type InternalAxiosRequestConfig } from 'axios'
import type {
  ApiKeyItem,
  AskResponse,
  AuthResponse,
  Chapter,
  CompareResponse,
  EntityGroupItem,
  EntityMention,
  ExportFormat,
  IntegrationSettings,
  JobStatusResponse,
  LensEnvelope,
  LensName,
  LibraryAnswer,
  MonitoringReport,
  PipelineOptions,
  Playlist,
  RecordingJob,
  SearchHit,
  SessionItem,
  SpeakerDetection,
  SubscriptionItem,
  SummaryLength,
  TranscriptSegment,
  UploadResponse,
  User,
  VocabularyTerm,
  WebhookDelivery,
  WebhookItem,
  Workspace,
  WorkspaceInvite,
  WorkspaceInvitePreview,
  WorkspaceRole,
  WorkspaceSummary,
} from '../types/api'

let _accessToken: string | null = null
let _refreshPromise: Promise<AuthResponse | null> | null = null

export const setAccessToken = (token: string | null): void => {
  _accessToken = token || null
}

export const getAccessToken = (): string | null => _accessToken

export const clearAccessToken = (): void => {
  _accessToken = null
}

export const getCsrfTokenFromCookie = (): string => {
  if (typeof document === 'undefined') return ''
  const match = document.cookie.match(/(?:^|;\s*)echotag_csrf=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}

const api = axios.create({
  baseURL: '/api/v1',
  timeout: 600000, // 10 minutes
  withCredentials: true,
})

// Attach in-memory Authorization bearer token + CSRF header automatically
api.interceptors.request.use((config) => {
  if (_accessToken) {
    config.headers.Authorization = `Bearer ${_accessToken}`
  }
  const method = (config.method || 'get').toUpperCase()
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = getCsrfTokenFromCookie()
    if (csrf) {
      config.headers['X-CSRF-Token'] = csrf
    }
  }
  return config
})

export const refreshSession = async (): Promise<AuthResponse | null> => {
  const csrf = getCsrfTokenFromCookie()
  if (!csrf) return null
  if (_refreshPromise) return _refreshPromise

  _refreshPromise = (async () => {
    try {
      const res = await axios.post<AuthResponse>(
        '/api/v1/auth/refresh',
        null,
        {
          withCredentials: true,
          headers: { 'X-CSRF-Token': csrf },
          timeout: 15000,
        }
      )
      setAccessToken(res.data.access_token)
      return res.data
    } catch {
      clearAccessToken()
      return null
    } finally {
      _refreshPromise = null
    }
  })()

  return _refreshPromise
}

// Automatically rotate access token on 401 when a valid refresh session cookie exists
api.interceptors.response.use(
  (resp) => resp,
  async (error) => {
    const original = (error?.config ?? {}) as InternalAxiosRequestConfig & { _retry?: boolean }
    const reqUrl = String(original.url || '')
    const isAuthMutation =
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/auth/signup') ||
      reqUrl.includes('/auth/refresh') ||
      reqUrl.includes('/auth/demo') ||
      reqUrl.includes('/auth/logout')

    if (error?.response?.status === 401 && !original._retry && !isAuthMutation) {
      original._retry = true
      const refreshed = await refreshSession()
      if (refreshed?.access_token) {
        original.headers = original.headers ?? {}
        original.headers.Authorization = `Bearer ${refreshed.access_token}`
        return api(original)
      }
    }
    return Promise.reject(error)
  }
)

export interface StreamTokenResult {
  stream_token: string
  token_type: string
  scope: 'media' | 'ws_live'
  job_id?: string | null
  expires_in_s: number
  single_use: boolean
}

export const mintStreamToken = async (
  scope: 'media' | 'ws_live',
  jobId: string | null = null
): Promise<StreamTokenResult> => {
  const payload = scope === 'media' ? { scope, job_id: jobId } : { scope }
  const res = await api.post<StreamTokenResult>('/auth/stream-token', payload)
  return res.data
}

export const getStreamMediaUrl = async (
  jobId: string
): Promise<{ url: string; expiresInS: number }> => {
  const minted = await mintStreamToken('media', jobId)
  return {
    url: `/api/v1/media/${encodeURIComponent(jobId)}?stream_token=${encodeURIComponent(minted.stream_token)}`,
    expiresInS: minted.expires_in_s,
  }
}

export const uploadAudio = async (
  file: File | Blob,
  options: PipelineOptions | null = null,
  onUploadProgress?: (progressEvent: AxiosProgressEvent) => void
): Promise<UploadResponse> => {
  const formData = new FormData()
  formData.append('file', file)
  if (options) {
    formData.append('options', JSON.stringify(options))
  }
  const res = await api.post<UploadResponse>('/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 0, // unlimited timeout for file uploads
    onUploadProgress,
  })
  return res.data
}

export const getStatus = async (jobId: string): Promise<JobStatusResponse> => {
  const res = await api.get<JobStatusResponse>(`/status/${jobId}`)
  return res.data
}

export const getResults = async (
  jobId: string,
  { redact = false }: { redact?: boolean } = {}
): Promise<RecordingJob> => {
  const res = await api.get<RecordingJob>(`/results/${jobId}`, {
    params: redact ? { redact: true } : undefined,
  })
  return res.data
}

export const getSharedAudioUrl = (token: string): string =>
  `/api/v1/shared/${encodeURIComponent(token)}/audio`

export const getSharedExportUrl = (
  jobId: string,
  format: ExportFormat | string,
  shareToken: string,
  { redact = false }: { redact?: boolean } = {}
): string => {
  const base = `/api/v1/export/${encodeURIComponent(jobId)}/${encodeURIComponent(String(format))}`
  const params = new URLSearchParams()
  params.set('share_token', shareToken)
  if (redact) {
    params.set('redact', 'true')
  }
  return `${base}?${params.toString()}`
}

export const fetchAuthorizedExportBlob = async (
  jobId: string,
  format: ExportFormat | string,
  { redact = false }: { redact?: boolean } = {}
): Promise<{ blob: Blob; contentType: string }> => {
  const res = await api.get<Blob>(
    `/export/${encodeURIComponent(jobId)}/${encodeURIComponent(String(format))}`,
    {
      params: redact ? { redact: true } : undefined,
      responseType: 'blob',
    }
  )
  const contentType = String(res.headers?.['content-type'] || '')
  return { blob: res.data, contentType }
}

export const getSharedThumbnailUrl = (
  jobId: string,
  chapterId: string,
  shareToken: string
): string | null => {
  if (!jobId || !chapterId || !shareToken) return null
  return `/api/v1/jobs/${encodeURIComponent(jobId)}/chapters/${encodeURIComponent(chapterId)}/thumbnail?share_token=${encodeURIComponent(shareToken)}`
}

export const fetchChapterThumbnailBlobUrl = async (
  jobId: string,
  chapterId: string
): Promise<string | null> => {
  if (!jobId || !chapterId) return null
  const res = await api.get<Blob>(
    `/jobs/${encodeURIComponent(jobId)}/chapters/${encodeURIComponent(chapterId)}/thumbnail`,
    { responseType: 'blob' }
  )
  return URL.createObjectURL(res.data)
}

export interface JobEventPayload {
  job_id?: string
  status?: string
  failed_stage?: string | null
  error?: string | null
  [key: string]: unknown
}

export const streamJobEvents = (
  jobId: string,
  {
    onEvent,
    onError,
  }: {
    onEvent: (payload: JobEventPayload) => void
    onError?: (err: unknown) => void
  }
): (() => void) => {
  const controller = new AbortController()
  const token = getAccessToken()

  const headers: Record<string, string> = {
    Accept: 'text/event-stream',
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  void (async () => {
    try {
      const resp = await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}/events`, {
        method: 'GET',
        headers,
        credentials: 'include',
        signal: controller.signal,
      })
      if (!resp.ok || !resp.body) {
        throw new Error(`SSE HTTP ${resp.status}`)
      }
      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let finished = false

      while (!controller.signal.aborted) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() || ''
        for (const chunk of parts) {
          for (const line of chunk.split('\n')) {
            if (!line.startsWith('data:')) continue
            const raw = line.slice(5).trim()
            if (!raw) continue
            try {
              const event = JSON.parse(raw) as JobEventPayload
              finished = ['done', 'failed', 'not_found'].includes(String(event.status))
              onEvent(event)
            } catch {
              // Ignore malformed SSE event payload
            }
          }
        }
      }
      // The server closes the stream after 10 minutes, and a long recording takes longer than that.
      if (!finished && !controller.signal.aborted) {
        throw new Error('Event stream ended before the recording was ready')
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        onError?.(err)
      }
    }
  })()

  return () => controller.abort()
}

export const importUrlAudio = async (
  url: string,
  options: PipelineOptions | null = null,
  force = false
): Promise<UploadResponse> => {
  const res = await api.post<UploadResponse>('/import-url', { url, options, force })
  return res.data
}

export const updateTitle = async (jobId: string, title: string): Promise<Record<string, unknown>> => {
  const res = await api.put<Record<string, unknown>>(`/jobs/${jobId}/title`, { title })
  return res.data
}

export const updateActionItem = async (
  jobId: string,
  idx: number,
  done: boolean
): Promise<Record<string, unknown>> => {
  const res = await api.put<Record<string, unknown>>(`/jobs/${jobId}/action-items/${idx}`, { done })
  return res.data
}

export const shareJob = async (jobId: string): Promise<{ share_token: string; share_url?: string }> => {
  const res = await api.post<{ share_token: string; share_url?: string }>(`/jobs/${jobId}/share`)
  return res.data
}

export const getSharedRecording = async (
  token: string,
  { redact = false }: { redact?: boolean } = {}
): Promise<RecordingJob> => {
  const res = await api.get<RecordingJob>(`/shared/${token}`, {
    params: redact ? { redact: true } : undefined,
  })
  return res.data
}

export const updateChapters = async (
  jobId: string,
  chaptersOrPayload: Chapter[] | Record<string, unknown>
): Promise<Record<string, unknown>> => {
  const payload = Array.isArray(chaptersOrPayload)
    ? { action: 'replace', chapters: chaptersOrPayload }
    : chaptersOrPayload
  const res = await api.put<Record<string, unknown>>(`/jobs/${jobId}/chapters`, payload)
  return res.data
}

export const getEvaluationMetrics = async (): Promise<Record<string, unknown>> => {
  const res = await api.get<Record<string, unknown>>('/evaluation')
  return res.data
}

export const getRecentJobs = async (): Promise<{ jobs?: RecordingJob[] } | RecordingJob[]> => {
  const res = await api.get<{ jobs?: RecordingJob[] } | RecordingJob[]>('/jobs')
  return res.data
}

export const deleteJob = async (jobId: string): Promise<Record<string, unknown>> => {
  const res = await api.delete<Record<string, unknown>>(`/jobs/${jobId}`)
  return res.data
}

export const retryJob = async (jobId: string): Promise<Record<string, unknown>> => {
  const res = await api.post<Record<string, unknown>>(`/jobs/${jobId}/retry`)
  return res.data
}

export const askQuestion = async (
  jobId: string,
  question: string,
  speaker: string | null = null
): Promise<AskResponse> => {
  const payload = speaker ? { question, speaker } : { question }
  const res = await api.post<AskResponse>(`/jobs/${jobId}/ask`, payload)
  return res.data
}

export const regenerateStudyGuide = async (jobId: string): Promise<Record<string, unknown>> => {
  const res = await api.post<Record<string, unknown>>(`/jobs/${jobId}/study-guide`)
  return res.data
}

export const generateJobLens = async (
  jobId: string,
  lens: LensName,
  chapterIds: string[] | null = null
): Promise<LensEnvelope> => {
  const body = chapterIds ? { chapter_ids: chapterIds } : undefined
  const res = await api.post<LensEnvelope>(`/jobs/${jobId}/lens/${lens}/generate`, body)
  return res.data
}

export const getJobLens = async (jobId: string, lens: LensName): Promise<LensEnvelope> => {
  const res = await api.get<LensEnvelope>(`/jobs/${jobId}/lens/${lens}`)
  return res.data
}

export const setJobLens = async (jobId: string, lens: LensName): Promise<Record<string, unknown>> => {
  const res = await api.put<Record<string, unknown>>(`/jobs/${jobId}/lens`, { lens })
  return res.data
}

export const searchRecordings = async (query: string): Promise<{ results?: SearchHit[] } | SearchHit[]> => {
  const res = await api.get<{ results?: SearchHit[] } | SearchHit[]>('/search', { params: { q: query } })
  return res.data
}

export const updateTranscript = async (
  jobId: string,
  transcript: TranscriptSegment[]
): Promise<Record<string, unknown>> => {
  const res = await api.put<Record<string, unknown>>(`/jobs/${jobId}/transcript`, { transcript })
  return res.data
}

export const renameSpeaker = async (
  jobId: string,
  oldSpeaker: string,
  newSpeaker: string
): Promise<Record<string, unknown>> => {
  const res = await api.put<Record<string, unknown>>(`/jobs/${jobId}/speakers`, {
    old_speaker: oldSpeaker,
    new_speaker: newSpeaker,
  })
  return res.data
}

// ── Authentication API ───────────────────────────────────────
export const loginUser = async (
  email: string,
  password: string,
  totpCode?: string
): Promise<AuthResponse> => {
  const payload: { email: string; password: string; totp_code?: string } = { email, password }
  if (totpCode && totpCode.trim()) payload.totp_code = totpCode.trim()
  const res = await api.post<AuthResponse>('/auth/login', payload)
  return res.data
}

export const signupUser = async (name: string, email: string, password: string): Promise<AuthResponse> => {
  const res = await api.post<AuthResponse>('/auth/signup', { name, email, password })
  return res.data
}

export const updateProgress = async (jobId: string, position: number): Promise<Record<string, unknown>> => {
  const res = await api.put<Record<string, unknown>>(`/jobs/${jobId}/progress`, { position })
  return res.data
}

export const updateProfile = async (name: string): Promise<User> => {
  const res = await api.put<User>('/auth/me', { name })
  return res.data
}

export const getMe = async (): Promise<User> => {
  const res = await api.get<User>('/auth/me')
  return res.data
}

export const demoLogin = async (): Promise<AuthResponse> => {
  const res = await api.post<AuthResponse>('/auth/demo')
  return res.data
}

export const logoutUser = async (): Promise<void> => {
  try {
    await api.post('/auth/logout')
  } finally {
    clearAccessToken()
  }
}

export const logoutAllSessions = async (): Promise<{ status: string; revoked_sessions?: number }> => {
  const res = await api.post<{ status: string; revoked_sessions?: number }>('/auth/logout-all')
  clearAccessToken()
  return res.data
}

export const listSessions = async (): Promise<{ sessions?: SessionItem[] }> => {
  const res = await api.get<{ sessions?: SessionItem[] }>('/auth/sessions')
  return res.data
}

export const revokeSession = async (sessionId: string): Promise<Record<string, unknown>> => {
  const res = await api.delete<Record<string, unknown>>(`/auth/sessions/${encodeURIComponent(sessionId)}`)
  return res.data
}

// ── Knowledge Layer API (Phase 6) ────────────────────────────
export const getEntities = async (): Promise<{ entities?: EntityGroupItem[] } & Record<string, unknown>> => {
  const res = await api.get<{ entities?: EntityGroupItem[] } & Record<string, unknown>>('/entities')
  return res.data
}

export const getEntityMentions = async (
  entityType: string,
  value: string
): Promise<{ mentions?: EntityMention[] } & Record<string, unknown>> => {
  const res = await api.get<{ mentions?: EntityMention[] } & Record<string, unknown>>(
    `/entities/${encodeURIComponent(entityType)}/${encodeURIComponent(value)}`
  )
  return res.data
}

export const getRelatedChapters = async (
  jobId: string,
  chapterId: string,
  limit = 5
): Promise<{ related?: SearchHit[] } & Record<string, unknown>> => {
  const res = await api.get<{ related?: SearchHit[] } & Record<string, unknown>>(
    `/jobs/${jobId}/chapters/${encodeURIComponent(chapterId)}/related`,
    { params: { limit } }
  )
  return res.data
}

export const getVocabulary = async (): Promise<{ terms?: VocabularyTerm[] } | VocabularyTerm[]> => {
  const res = await api.get<{ terms?: VocabularyTerm[] } | VocabularyTerm[]>('/vocabulary')
  return res.data
}

export const addVocabularyTerm = async (term: string, category = 'General'): Promise<VocabularyTerm> => {
  const res = await api.post<VocabularyTerm>('/vocabulary', { term, category })
  return res.data
}

export const deleteVocabularyTerm = async (termId: string): Promise<Record<string, unknown>> => {
  const res = await api.delete<Record<string, unknown>>(`/vocabulary/${encodeURIComponent(termId)}`)
  return res.data
}

export const getJobSummaryVariant = async (
  jobId: string,
  length: SummaryLength = 'tldr',
  lang = 'en'
): Promise<{ summary: string; length?: string; lang?: string; cached?: boolean }> => {
  const res = await api.get<{ summary: string; length?: string; lang?: string; cached?: boolean }>(
    `/jobs/${jobId}/summary`,
    { params: { length, lang } }
  )
  return res.data
}

// ── Clips, Playlists & Compare API (Phase 7) ─────────────────
export const downloadJobClip = async (
  jobId: string,
  start: number,
  end: number,
  format: 'audio' | 'video' = 'audio'
): Promise<{ blob: Blob; filename: string }> => {
  const res = await api.post<Blob>(
    `/jobs/${jobId}/clips`,
    { start, end, format },
    { responseType: 'blob' }
  )
  const disp = String(res.headers?.['content-disposition'] || '')
  const match = disp.match(/filename="?([^"]+)"?/i)
  const ext = format === 'video' ? 'mp4' : 'mp3'
  const filename = match ? match[1] : `clip_${Math.floor(start)}s_${Math.floor(end)}s.${ext}`
  return { blob: res.data, filename }
}

export const createPlaylist = async (
  query: string,
  title: string | null = null,
  limit = 10
): Promise<Playlist> => {
  const res = await api.post<Playlist>('/playlists', { query, title, limit })
  return res.data
}

export const listPlaylists = async (): Promise<{ playlists?: Playlist[] } | Playlist[]> => {
  const res = await api.get<{ playlists?: Playlist[] } | Playlist[]>('/playlists')
  return res.data
}

export const deletePlaylist = async (playlistId: string): Promise<Record<string, unknown>> => {
  const res = await api.delete<Record<string, unknown>>(`/playlists/${encodeURIComponent(playlistId)}`)
  return res.data
}

export const compareRecordings = async (a: string, b: string): Promise<CompareResponse> => {
  const res = await api.post<CompareResponse>('/compare', { a, b })
  return res.data
}

// ── Automation & Integrations API (Phase 9) ──────────────────
export const listApiKeys = async (): Promise<{ keys?: ApiKeyItem[] } | ApiKeyItem[]> => {
  const res = await api.get<{ keys?: ApiKeyItem[] } | ApiKeyItem[]>('/api-keys')
  return res.data
}

export const createApiKey = async ({
  name,
  scopes = ['read', 'write'],
  rateLimitPerMin = null,
}: {
  name: string
  scopes?: string[]
  rateLimitPerMin?: number | string | null
}): Promise<ApiKeyItem> => {
  const payload: { name: string; scopes: string[]; rate_limit_per_min?: number } = { name, scopes }
  if (rateLimitPerMin) payload.rate_limit_per_min = Number(rateLimitPerMin)
  const res = await api.post<ApiKeyItem>('/api-keys', payload)
  return res.data
}

export const revokeApiKey = async (keyId: string): Promise<Record<string, unknown>> => {
  const res = await api.delete<Record<string, unknown>>(`/api-keys/${encodeURIComponent(keyId)}`)
  return res.data
}

export const listWebhooks = async (): Promise<{ webhooks?: WebhookItem[] } | WebhookItem[]> => {
  const res = await api.get<{ webhooks?: WebhookItem[] } | WebhookItem[]>('/webhooks')
  return res.data
}

export const createWebhook = async ({
  url,
  events = ['job.completed', 'job.failed'],
  secret = null,
}: {
  url: string
  events?: string[]
  secret?: string | null
}): Promise<WebhookItem> => {
  const payload: { url: string; events: string[]; secret?: string } = { url, events }
  if (secret) payload.secret = secret
  const res = await api.post<WebhookItem>('/webhooks', payload)
  return res.data
}

export const deleteWebhook = async (webhookId: string): Promise<Record<string, unknown>> => {
  const res = await api.delete<Record<string, unknown>>(`/webhooks/${encodeURIComponent(webhookId)}`)
  return res.data
}

export const getWebhookDeliveries = async (
  webhookId: string
): Promise<{ deliveries?: WebhookDelivery[] } | WebhookDelivery[]> => {
  const res = await api.get<{ deliveries?: WebhookDelivery[] } | WebhookDelivery[]>(
    `/webhooks/${encodeURIComponent(webhookId)}/deliveries`
  )
  return res.data
}

export const testWebhook = async (webhookId: string): Promise<Record<string, unknown>> => {
  const res = await api.post<Record<string, unknown>>(`/webhooks/${encodeURIComponent(webhookId)}/test`)
  return res.data
}

export const listSubscriptions = async (): Promise<
  { subscriptions?: SubscriptionItem[] } | SubscriptionItem[]
> => {
  const res = await api.get<{ subscriptions?: SubscriptionItem[] } | SubscriptionItem[]>('/subscriptions')
  return res.data
}

export const createSubscription = async ({
  feedUrl,
  title = null,
  outputLens = 'podcast',
  autoGenerateLens = true,
}: {
  feedUrl: string
  title?: string | null
  outputLens?: LensName
  autoGenerateLens?: boolean
}): Promise<SubscriptionItem> => {
  const res = await api.post<SubscriptionItem>('/subscriptions', {
    feed_url: feedUrl,
    title: title || undefined,
    output_lens: outputLens,
    auto_generate_lens: autoGenerateLens,
  })
  return res.data
}

export const deleteSubscription = async (subId: string): Promise<Record<string, unknown>> => {
  const res = await api.delete<Record<string, unknown>>(`/subscriptions/${encodeURIComponent(subId)}`)
  return res.data
}

export const checkSubscriptionNow = async (subId: string): Promise<Record<string, unknown>> => {
  const res = await api.post<Record<string, unknown>>(`/subscriptions/${encodeURIComponent(subId)}/check`)
  return res.data
}

export const getIntegrationsSettings = async (): Promise<IntegrationSettings> => {
  const res = await api.get<IntegrationSettings>('/integrations')
  return res.data
}

export const updateIntegrationsSettings = async (
  payload: Record<string, unknown>
): Promise<IntegrationSettings> => {
  const res = await api.put<IntegrationSettings>('/integrations', payload)
  return res.data
}

export const testIntegration = async (provider: string): Promise<Record<string, unknown>> => {
  const res = await api.post<Record<string, unknown>>(`/integrations/test/${encodeURIComponent(provider)}`)
  return res.data
}

export const pushJobToIntegration = async (
  jobId: string,
  provider: string
): Promise<Record<string, unknown>> => {
  const res = await api.post<Record<string, unknown>>(
    `/jobs/${encodeURIComponent(jobId)}/integrations/${encodeURIComponent(provider)}`
  )
  return res.data
}

// ── Ask the library ──────────────────────────────────────────
export const askLibrary = async (question: string, workspaceId: string | null = null): Promise<LibraryAnswer> => {
  const res = await api.post<LibraryAnswer>('/ask', { question, workspace_id: workspaceId })
  return res.data
}

// ── Monitoring ───────────────────────────────────────────────
export const getMonitoring = async (days: number, scope: 'mine' | 'all'): Promise<MonitoringReport> => {
  const res = await api.get<MonitoringReport>('/monitoring', {
    // Days start at midnight where the user is
    params: { days, scope, tz_offset: -new Date().getTimezoneOffset() },
  })
  return res.data
}

// ── Speakers by voice ────────────────────────────────────────
export const detectSpeakers = async (jobId: string, speakers: number | null = null): Promise<SpeakerDetection> => {
  const res = await api.post<SpeakerDetection>(`/jobs/${jobId}/speakers/detect`, { speakers })
  return res.data
}

export const getSpeakerDetection = async (jobId: string): Promise<SpeakerDetection> => {
  const res = await api.get<SpeakerDetection>(`/jobs/${jobId}/speakers/detect`)
  return res.data
}

// ── Workspaces ───────────────────────────────────────────────
const workspacePath = (workspaceId: string): string => `/workspaces/${encodeURIComponent(workspaceId)}`

export const getWorkspaces = async (): Promise<WorkspaceSummary[]> => {
  const res = await api.get<{ workspaces: WorkspaceSummary[] }>('/workspaces')
  return res.data.workspaces
}

export const createWorkspace = async (name: string): Promise<{ workspace_id: string }> => {
  const res = await api.post<{ workspace_id: string }>('/workspaces', { name })
  return res.data
}

export const getWorkspace = async (workspaceId: string): Promise<Workspace> => {
  const res = await api.get<Workspace>(workspacePath(workspaceId))
  return res.data
}

export const renameWorkspace = async (workspaceId: string, name: string): Promise<void> => {
  await api.patch(workspacePath(workspaceId), { name })
}

export const deleteWorkspace = async (workspaceId: string): Promise<void> => {
  await api.delete(workspacePath(workspaceId))
}

export const setWorkspaceRole = async (workspaceId: string, userId: string, role: WorkspaceRole): Promise<void> => {
  await api.put(`${workspacePath(workspaceId)}/members/${encodeURIComponent(userId)}`, { role })
}

export const removeWorkspaceMember = async (workspaceId: string, userId: string): Promise<void> => {
  await api.delete(`${workspacePath(workspaceId)}/members/${encodeURIComponent(userId)}`)
}

export const createWorkspaceInvite = async (workspaceId: string, role: WorkspaceRole): Promise<WorkspaceInvite> => {
  const res = await api.post<WorkspaceInvite>(`${workspacePath(workspaceId)}/invites`, { role })
  return res.data
}

export const cancelWorkspaceInvite = async (workspaceId: string, inviteId: string): Promise<void> => {
  await api.delete(`${workspacePath(workspaceId)}/invites/${encodeURIComponent(inviteId)}`)
}

export const getWorkspaceInvite = async (token: string): Promise<WorkspaceInvitePreview> => {
  const res = await api.get<WorkspaceInvitePreview>(`/workspace-invites/${encodeURIComponent(token)}`)
  return res.data
}

export const acceptWorkspaceInvite = async (token: string): Promise<{ workspace_id: string }> => {
  const res = await api.post<{ workspace_id: string }>(`/workspace-invites/${encodeURIComponent(token)}/accept`)
  return res.data
}

export const shareWithWorkspace = async (workspaceId: string, jobId: string): Promise<void> => {
  await api.put(`${workspacePath(workspaceId)}/recordings/${encodeURIComponent(jobId)}`)
}

export const unshareFromWorkspace = async (workspaceId: string, jobId: string): Promise<void> => {
  await api.delete(`${workspacePath(workspaceId)}/recordings/${encodeURIComponent(jobId)}`)
}

export default api
