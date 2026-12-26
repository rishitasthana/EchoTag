/**
 * Shared TypeScript API contracts for the EchoTag frontend.
 *
 * Designed for incremental adoption: existing `.js` / `.jsx` views continue working
 * while typed API clients, hooks, contexts, and new `.ts` / `.tsx` modules get
 * full compile-time type safety against the FastAPI backend schema.
 */

export type LensName = 'overview' | 'study' | 'meeting' | 'podcast'

export type JobStatus =
  | 'queued'
  | 'transcribing'
  | 'speaker_tagging'
  | 'segmenting'
  | 'summarizing'
  | 'audio_analysis'
  | 'highlight_generation'
  | 'lens_generation'
  | 'done'
  | 'failed'

export type GeneratorSource = 'local' | 'gemini' | 'openai'

export type ExportFormat = 'html' | 'md' | 'srt' | 'vtt' | 'txt' | 'json' | 'docx' | 'pptx' | 'cards' | 'chapters'

export type SummaryLength = 'tldr' | 'bullets' | 'detailed'

export interface User {
  user_id: string
  email: string
  name: string
  tier?: string
  is_demo?: boolean
  totp_enabled?: boolean
  avatar_url?: string | null
  created_at?: string
}

export interface AuthResponse {
  access_token: string
  token_type?: string
  csrf_token?: string | null
  user: User
}

export interface SessionItem {
  session_id: string
  family_id: string
  created_at?: string
  last_used_at?: string
  expires_at?: string
  user_agent?: string
  ip_address?: string
}

export interface PipelineOptions {
  whisper_model?: string
  translate?: boolean
  output_lens?: LensName
  generate_lens_now?: boolean
  extra_terms?: string[]
  enable_pyannote?: boolean
  [key: string]: unknown
}

export interface WordToken {
  word: string
  start: number
  end: number
  probability?: number
}

export interface TranscriptSegment {
  id?: string | number
  start: number
  end: number
  text: string
  speaker?: string
  words?: WordToken[]
}

export interface EntityMentionItem {
  type: string
  value: string
  start?: number
  end?: number
  timestamp?: number
}

export interface Chapter {
  chapter_id: string
  title: string
  headline?: string
  summary?: string
  start?: number
  end?: number
  start_time?: number
  end_time?: number
  sentence_indices?: number[]
  thumbnail_url?: string | null
  density_score?: number
  entities?: EntityMentionItem[]
}

export interface ActionItem {
  id?: string
  task?: string
  text?: string
  owner?: string
  due_date?: string | null
  completed?: boolean
  done?: boolean
  chapter_id?: string
  start?: number
  end?: number
}

export interface StudyNoteSection {
  chapter_id: string
  start: number
  end: number
  heading: string
  time_range?: string
  bullets: string[]
}

export interface GlossaryTerm {
  term: string
  definition: string
  chapter_id: string
  start: number
  end: number
}

export interface CueCard {
  id: string
  front: string
  back: string
  hint?: string
  chapter_id: string
  start: number
  end: number
  timestamp: number
  speaker?: string
}

export interface McqQuestion {
  id: string
  question: string
  options: string[]
  correct_index: number
  explanation: string
  chapter_id: string
  start: number
  end: number
  timestamp: number
}

export interface QaPair {
  id: string
  question: string
  answer: string
  chapter_id: string
  start: number
  end: number
  timestamp: number
  time_formatted?: string
  topic?: string
}

export interface StudyLensItems {
  simple_explanation?: string
  key_takeaways?: string[]
  note_sections?: StudyNoteSection[]
  glossary?: GlossaryTerm[]
  cue_cards?: CueCard[]
  mcq_questions?: McqQuestion[]
  qa_pairs?: QaPair[]
  [key: string]: unknown
}

export interface MeetingDecision {
  id: string
  decision: string
  chapter_id: string
  start: number
  end: number
  speaker?: string
}

export interface MeetingFollowUp {
  id: string
  topic: string
  details: string
  chapter_id: string
  start: number
  end: number
}

export interface MeetingLensItems {
  decisions?: MeetingDecision[]
  action_items?: ActionItem[]
  follow_ups?: MeetingFollowUp[]
  minutes?: string
  [key: string]: unknown
}

export interface PodcastQuote {
  id: string
  quote: string
  speaker?: string
  chapter_id: string
  start: number
  end: number
  timestamp: number
  time_formatted?: string
}

export interface PodcastLensItems {
  show_notes?: string
  chapter_list?: string
  quotable_moments?: PodcastQuote[]
  [key: string]: unknown
}

export interface LensEnvelope<T = Record<string, unknown>> {
  generated_by?: GeneratorSource | string
  generated_at?: string
  stale?: boolean
  stale_chapters?: string[]
  items?: T
}

export interface LensOutputs {
  overview?: LensEnvelope
  study?: LensEnvelope<StudyLensItems>
  meeting?: LensEnvelope<MeetingLensItems>
  podcast?: LensEnvelope<PodcastLensItems>
  [key: string]: LensEnvelope | undefined
}

export interface DensityWindow {
  start: number
  end: number
  score: number
}

export interface DensitySeries {
  windows?: DensityWindow[]
  peaks?: DensityWindow[]
  [key: string]: unknown
}

export interface SentimentTimeline {
  windows?: Array<Record<string, unknown>>
  speakers?: Record<string, unknown>
  [key: string]: unknown
}

export interface RecordingJob {
  job_id: string
  filename: string
  title?: string | null
  user_id?: string | null
  upload_time?: string
  status: JobStatus | string
  failed_stage?: string | null
  error?: string | null
  duration?: number
  language?: string | null
  language_probability?: number | null
  playback_position?: number
  summary?: string
  tags?: string[]
  transcript?: TranscriptSegment[]
  chapters?: Chapter[]
  action_items?: ActionItem[]
  filler_timestamps?: number[]
  dead_air_timestamps?: Array<Record<string, unknown>>
  highlight_clip_path?: string | null
  speaker_map?: Record<string, string>
  speakers?: string[]
  speakers_count?: number
  share_token?: string | null
  study_guide?: StudyLensItems
  lens?: LensName
  suggested_lens?: LensName
  lens_outputs?: LensOutputs
  vocabulary_used?: string[]
  summary_variants?: Record<string, { summary: string; [key: string]: unknown }>
  density_series?: DensitySeries
  diarization_mode?: string
  diarization_notice?: string | null
  sentiment_timeline?: SentimentTimeline
  cover_art?: string | null
  options?: PipelineOptions
  /** Missing on copies saved before workspaces existed, which are always the user's own. */
  access_role?: WorkspaceRole
  workspace_ids?: string[]
  speaker_detection?: SpeakerDetection | null
  [key: string]: unknown
}

export interface JobStatusResponse {
  job_id: string
  status: JobStatus | string
  failed_stage?: string | null
  error?: string | null
  progress?: number | null
  stage?: string
}

export interface UploadResponse {
  job_id: string
  status?: JobStatus | string
  duplicate?: boolean
  message?: string
  [key: string]: unknown
}

export interface AskCitation {
  timestamp?: number
  text?: string
  chapter_id?: string
  speaker?: string
  score?: number
}

export interface AskResponse {
  answer: string
  confidence?: number
  citations?: AskCitation[]
  [key: string]: unknown
}

export interface SearchHit {
  job_id: string
  title?: string
  chapter_id?: string
  chapter_title?: string
  start?: number
  timestamp?: number
  snippet?: string
  score?: number
  thumbnail_url?: string | null
  [key: string]: unknown
}

export interface EntityGroupItem {
  type: string
  value: string
  count: number
}

export interface EntityMention {
  job_id: string
  title?: string
  chapter_id?: string
  chapter_title?: string
  timestamp?: number
  snippet?: string
}

export interface VocabularyTerm {
  id: string
  term: string
  category: string
  created_at?: string
}

export interface PlaylistSegment {
  job_id: string
  title?: string
  chapter_id?: string
  chapter_title?: string
  start: number
  end: number
  score?: number
}

export interface Playlist {
  playlist_id: string
  title: string
  query: string
  items: PlaylistSegment[]
  created_at?: string
}

export interface CompareResponse {
  a: RecordingJob
  b: RecordingJob
  shared_topics?: string[]
  unique_to_a?: string[]
  unique_to_b?: string[]
  aligned_chapters?: Array<Record<string, unknown>>
  diff_summary?: string
  [key: string]: unknown
}

export interface ApiKeyItem {
  key_id: string
  name: string
  prefix?: string
  scopes: string[]
  rate_limit_per_min?: number | null
  created_at?: string
  last_used_at?: string | null
  api_key?: string
}

export interface WebhookItem {
  webhook_id: string
  url: string
  events: string[]
  created_at?: string
}

export interface WebhookDelivery {
  delivery_id?: string
  event: string
  status_code?: number | null
  success: boolean
  attempt?: number
  error?: string | null
  created_at?: string
}

export interface SubscriptionItem {
  subscription_id: string
  feed_url: string
  title?: string
  output_lens?: LensName
  auto_generate_lens?: boolean
  last_checked_at?: string | null
  created_at?: string
}

export interface IntegrationSettings {
  smtp_enabled?: boolean
  smtp_to?: string
  slack_configured?: boolean
  notion_configured?: boolean
  notion_parent_page_id?: string
  [key: string]: unknown
}

export interface LibraryCitation {
  number: number
  job_id: string
  recording_title: string
  chapter_title?: string | null
  speaker?: string | null
  start: number
  end: number
  time_formatted: string
  snippet: string
  score: number
}

export interface LibraryAnswer {
  answer: string
  citations: LibraryCitation[]
  engine: GeneratorSource
  recordings_searched: number
}

export type WorkspaceRole = 'owner' | 'editor' | 'viewer'

export interface WorkspaceSummary {
  workspace_id: string
  name: string
  role: WorkspaceRole
  members_count: number
  recordings_count: number
}

export interface WorkspaceMember {
  user_id: string
  name: string
  email: string
  role: WorkspaceRole
}

export interface WorkspaceInvite {
  invite_id: string
  role: WorkspaceRole
  expires_at: string
  /** Only in the reply that creates the invite. */
  token?: string
}

export interface Workspace {
  workspace_id: string
  name: string
  role: WorkspaceRole
  members: WorkspaceMember[]
  invites: WorkspaceInvite[]
  recordings: Array<RecordingJob & { owner_name: string }>
}

export interface WorkspaceInvitePreview {
  workspace_id: string
  workspace_name: string
  role: WorkspaceRole
  already_member: boolean
}

export interface SpeakerDetection {
  status: 'idle' | 'running' | 'done' | 'failed'
  progress?: number | null
  error?: string | null
}

export interface MonitoringReport {
  is_admin: boolean
  scope: 'mine' | 'all'
  days: number
  totals: {
    runs: number
    done: number
    failed: number
    running: number
    success_rate: number | null
    audio_seconds: number
    median_seconds: number | null
    p95_seconds: number | null
    speed: number | null
  }
  stages: Array<{ stage: string; median_seconds: number; share: number }>
  daily: Array<{ date: string; done: number; failed: number }>
  failures: Array<{ job_id: string; title: string | null; stage: string | null; error: string | null; at: string }>
  active: Array<{ job_id: string; title: string | null; status: string; progress: number | null }>
  server: Record<string, unknown> | null
}
