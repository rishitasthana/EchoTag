"""
EchoTag — Pydantic schemas for API request/response.
"""
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.config import settings

LensName = Literal["overview", "study", "meeting", "podcast"]


class UploadResponse(BaseModel):
    job_id: str
    message: str = "Job queued for processing"


class ImportUrlRequest(BaseModel):
    url: str
    force: bool = False
    options: dict | None = None


class StatusResponse(BaseModel):
    job_id: str
    status: str
    error: str | None = None
    # Share of the recording transcribed so far (0 to 1), only while status is "transcribing"
    progress: float | None = None


class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str
    speaker: str | None = None


class Chapter(BaseModel):
    chapter_id: str | None = None
    start: float
    end: float
    title: str
    summary: str
    sentence_indices: list[int] = []
    thumbnail_path: str | None = None
    thumbnail_url: str | None = None
    entities: list[dict[str, Any]] = []


class DeadAirSpan(BaseModel):
    start: float
    end: float


class PipelineOptions(BaseModel):
    whisper_model: str = Field(default_factory=lambda: settings.WHISPER_MODEL_SIZE)
    enable_diarization: bool = True
    enable_speaker_turns: bool = True
    enable_neural_diarization: bool = False
    enable_chaptering: bool = True
    enable_fillers: bool = True
    task: str = "transcribe"
    output_lens: LensName = "overview"
    generate_lens_now: bool = False
    custom_terms: list[str] = []


class ActionItem(BaseModel):
    id: str
    task: str
    owner: str = "Team"
    completed: bool = False


class JobResult(BaseModel):
    job_id: str
    filename: str
    title: str | None = None
    subtitle: str | None = None
    category: str | None = None
    summary: str | None = None
    cover_art: str | None = None
    model_version: str | None = None
    sample_rate: str | None = None
    speakers_count: int | None = None
    speakers: list[str] = []
    highlight_clip: dict | None = None
    duration: float | None = None
    upload_time: datetime
    status: str
    error: str | None = None
    failed_stage: str | None = None
    user_id: str | None = None
    language: str | None = None
    language_probability: float | None = None
    transcript: list[TranscriptSegment] = []
    chapters: list[Chapter] = []
    filler_timestamps: list[float] = []
    dead_air_timestamps: list[DeadAirSpan] = []
    highlight_clip_path: str | None = None
    speaker_map: dict[str, str] = {}
    playback_position: float = 0.0
    options: dict = {}
    tags: list[str] = []
    action_items: list[dict] = []
    share_token: str | None = None
    study_guide: dict = {}
    media_type: str | None = None
    lens: str = "overview"
    suggested_lens: str = "overview"
    lens_outputs: dict[str, Any] = {}
    vocabulary_used: list[str] = []
    summary_variants: dict[str, Any] = {}
    density_series: dict[str, Any] = {}
    diarization_mode: str = "speaker_turns"
    diarization_notice: str | None = None
    speaker_detection: dict[str, Any] | None = None  # app/services/speaker_detection.py
    sentiment_timeline: dict[str, Any] = {}
    pii_redaction: dict[str, Any] = {}
    # What the signed-in user may do: owner, editor or viewer. Public links are read-only.
    access_role: Literal["owner", "editor", "viewer"] = "viewer"
    workspace_ids: list[str] = []


class JobSummaryItem(BaseModel):
    job_id: str
    filename: str
    title: str
    subtitle: str | None = None
    category: str | None = None
    summary: str | None = None
    cover_art: str | None = None
    media_type: str | None = None
    lens: str = "overview"
    suggested_lens: str = "overview"
    upload_time: datetime | None = None
    status: str
    error: str | None = None
    failed_stage: str | None = None
    user_id: str | None = None
    language: str | None = None
    language_probability: float | None = None
    playback_position: float = 0.0
    chapters_count: int = 0
    actions_count: int = 0
    duration: float = 0.0
    file_hash: str | None = None
    tags: list[str] = []
    action_items: list[dict] = []


class JobListResponse(BaseModel):
    jobs: list[JobSummaryItem]


class UpdateChaptersRequest(BaseModel):
    chapters: list[Chapter] | None = None
    action: Literal["replace", "rename", "merge_next", "split"] = "replace"
    chapter_id: str | None = None
    title: str | None = None
    sentence_index: int | None = None
    recompute_summaries: bool = True


class UpdateTranscriptRequest(BaseModel):
    transcript: list[TranscriptSegment]


class RenameSpeakerRequest(BaseModel):
    old_speaker: str
    new_speaker: str


class DetectSpeakersRequest(BaseModel):
    # How many people speak, when the user knows. Otherwise it is worked out from the voices.
    speakers: int | None = Field(default=None, ge=1, le=20)


class AskQuestionRequest(BaseModel):
    question: str
    speaker: str | None = None


class Citation(BaseModel):
    start: float
    end: float
    time_formatted: str
    speaker: str | None = None
    snippet: str
    score: float


class AskQuestionResponse(BaseModel):
    answer: str
    citations: list[Citation] = []
    confidence: float = 1.0
    speaker_filter: str | None = None


class AskLibraryRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=500)
    # Limits the search to one workspace. Without it, everything the user can see is searched.
    workspace_id: str | None = Field(default=None, max_length=64)


class LibraryCitation(BaseModel):
    number: int  # the [n] in the answer
    job_id: str
    recording_title: str
    chapter_title: str | None = None
    speaker: str | None = None
    start: float
    end: float
    time_formatted: str
    snippet: str
    score: float


class AskLibraryResponse(BaseModel):
    answer: str
    citations: list[LibraryCitation] = []
    engine: str = "local"  # local | gemini | openai
    recordings_searched: int = 0


class SemanticSearchResult(BaseModel):
    job_id: str
    title: str
    recording_title: str | None = None
    filename: str
    timestamp: float
    time_formatted: str
    speaker: str | None = None
    chapter_id: str | None = None
    chapter_title: str | None = None
    thumbnail_url: str | None = None
    snippet: str
    score: float
    type: str = "transcript"


class SemanticSearchResponse(BaseModel):
    query: str
    results: list[SemanticSearchResult] = []


class SignUpRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=12, max_length=128)


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)
    totp_code: str | None = Field(default=None, max_length=32)


class GoogleLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id_token: str = Field(..., min_length=1, max_length=8192)


class UserResponse(BaseModel):
    user_id: str
    email: str
    name: str
    tier: str = "Pro"
    is_demo: bool = False
    totp_enabled: bool = False
    avatar_url: str | None = None
    created_at: datetime | None = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    csrf_token: str | None = None
    user: UserResponse


class SessionItem(BaseModel):
    session_id: str
    family_id: str
    created_at: str = ""
    last_used_at: str = ""
    expires_at: str = ""
    user_agent: str = ""
    ip_address: str = ""


class SessionListResponse(BaseModel):
    sessions: list[SessionItem] = []


class TotpSetupResponse(BaseModel):
    secret: str
    otpauth_uri: str
    recovery_codes: list[str]


class TotpEnableRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(..., min_length=6, max_length=12)


class TotpDisableRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(..., min_length=1, max_length=128)


class StreamTokenRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scope: Literal["media", "ws_live"]
    job_id: str | None = Field(default=None, min_length=1, max_length=128)


class StreamTokenResponse(BaseModel):
    stream_token: str
    token_type: str = "stream"
    scope: Literal["media", "ws_live"]
    job_id: str | None = None
    expires_in_s: int
    single_use: bool


class UpdateProgressRequest(BaseModel):
    position: float


class UpdateProfileRequest(BaseModel):
    name: str


class UpdateTitleRequest(BaseModel):
    title: str


class UpdateActionItemRequest(BaseModel):
    done: bool


class GenerateLensRequest(BaseModel):
    chapter_ids: list[str] | None = None


class UpdateLensRequest(BaseModel):
    lens: LensName


class LensEnvelopeResponse(BaseModel):
    lens: LensName
    generated_by: str
    generated_at: str
    stale: bool = False
    items: dict[str, Any] = {}


class EntitySummaryItem(BaseModel):
    type: str
    value: str
    count: int
    recordings_count: int
    sample_job_id: str | None = None
    sample_chapter_id: str | None = None
    sample_timestamp: float = 0.0


class EntitiesIndexResponse(BaseModel):
    entities: list[EntitySummaryItem] = []
    engine: str = "regex"
    spacy_available: bool = False


class EntityMentionItem(BaseModel):
    job_id: str
    recording_title: str
    chapter_id: str
    chapter_title: str
    timestamp: float
    time_formatted: str
    snippet: str
    type: str
    value: str


class EntityMentionsResponse(BaseModel):
    type: str
    value: str
    mentions: list[EntityMentionItem] = []


class RelatedChapterItem(BaseModel):
    job_id: str
    recording_title: str
    chapter_id: str
    chapter_title: str
    summary: str = ""
    timestamp: float
    time_formatted: str
    thumbnail_url: str | None = None
    score: float


class RelatedChaptersResponse(BaseModel):
    job_id: str
    chapter_id: str
    related: list[RelatedChapterItem] = []


class VocabularyCreateRequest(BaseModel):
    term: str
    category: str = "General"


class VocabularyUpdateRequest(BaseModel):
    term: str
    category: str | None = None


class VocabularyItemResponse(BaseModel):
    term_id: str
    user_id: str
    term: str
    category: str = "General"
    created_at: datetime | None = None


class VocabularyListResponse(BaseModel):
    terms: list[VocabularyItemResponse] = []


class SummaryVariantResponse(BaseModel):
    length: str
    lang: str
    summary: str
    bullets: list[str] = []
    generated_by: str = "local"
    translated: bool = False
    cached: bool = False


class ClipRequest(BaseModel):
    start: float
    end: float
    format: Literal["audio", "video"] = "audio"


class PlaylistClipItem(BaseModel):
    job_id: str
    recording_title: str
    chapter_id: str | None = None
    chapter_title: str | None = None
    start: float
    end: float
    time_formatted: str
    snippet: str = ""
    media_type: str = "audio"
    score: float = 0.0


class CreatePlaylistRequest(BaseModel):
    query: str
    title: str | None = None
    limit: int = 10


class PlaylistResponse(BaseModel):
    playlist_id: str
    user_id: str
    query: str
    title: str
    clips: list[PlaylistClipItem] = []
    created_at: datetime | None = None


class PlaylistListResponse(BaseModel):
    playlists: list[PlaylistResponse] = []


class CompareRequest(BaseModel):
    a: str
    b: str


class CompareResponse(BaseModel):
    a: dict[str, Any]
    b: dict[str, Any]
    shared_topics: list[str] = []
    unique_to_a: list[str] = []
    unique_to_b: list[str] = []
    aligned_chapters: list[dict[str, Any]] = []
    diff_summary: str


# ── Automation, API Keys, Webhooks, RSS & Integrations (Phase 9) ──────────────

class ApiKeyCreateRequest(BaseModel):
    name: str
    scopes: list[Literal["read", "write"]] = ["read", "write"]
    rate_limit_per_min: int | None = None


class ApiKeyItem(BaseModel):
    key_id: str
    user_id: str
    name: str
    key_prefix: str
    scopes: list[str]
    rate_limit_per_min: int
    created_at: datetime | None = None
    last_used_at: datetime | None = None
    revoked: bool = False
    revoked_at: datetime | None = None


class ApiKeyCreatedResponse(BaseModel):
    api_key: ApiKeyItem
    raw_key: str


class ApiKeyListResponse(BaseModel):
    api_keys: list[ApiKeyItem] = []


class WebhookCreateRequest(BaseModel):
    url: str
    events: list[Literal["job.completed", "job.failed"]] = ["job.completed", "job.failed"]
    secret: str | None = None


class WebhookItem(BaseModel):
    webhook_id: str
    user_id: str
    url: str
    events: list[str]
    active: bool = True
    has_secret: bool = True
    secret_preview: str = ""
    created_at: datetime | None = None


class WebhookCreatedResponse(BaseModel):
    webhook: WebhookItem
    signing_secret: str


class WebhookListResponse(BaseModel):
    webhooks: list[WebhookItem] = []


class WebhookDeliveryItem(BaseModel):
    delivery_id: str
    webhook_id: str
    user_id: str
    job_id: str = ""
    event: str = ""
    status: str
    attempt: int = 1
    http_status: int | None = None
    error: str | None = None
    response_excerpt: str | None = None
    created_at: datetime | None = None
    delivered_at: datetime | None = None


class WebhookDeliveriesResponse(BaseModel):
    deliveries: list[WebhookDeliveryItem] = []


class SubscriptionCreateRequest(BaseModel):
    feed_url: str
    title: str | None = None
    output_lens: Literal["overview", "study", "meeting", "podcast"] = "podcast"
    auto_generate_lens: bool = True


class SubscriptionItem(BaseModel):
    sub_id: str
    user_id: str
    feed_url: str
    title: str
    output_lens: str = "podcast"
    auto_generate_lens: bool = True
    active: bool = True
    last_checked_at: datetime | None = None
    last_error: str | None = None
    ingested_count: int = 0
    created_at: datetime | None = None


class SubscriptionListResponse(BaseModel):
    subscriptions: list[SubscriptionItem] = []
    watch_dir_enabled: bool = False


class SubscriptionCheckResponse(BaseModel):
    sub_id: str
    feed_title: str | None = None
    ingested: list[dict[str, Any]] = []
    skipped: int = 0
    error: str | None = None


class IntegrationSettingsResponse(BaseModel):
    user_id: str
    email_enabled: bool = False
    email_to: str = ""
    smtp_configured: bool = False
    slack_enabled: bool = False
    has_slack_webhook: bool = False
    slack_webhook_masked: str = ""
    notion_enabled: bool = False
    notion_parent_page_id: str = ""
    has_notion_token: bool = False
    notion_token_masked: str = ""
    updated_at: datetime | None = None


class IntegrationSettingsUpdateRequest(BaseModel):
    email_enabled: bool | None = None
    email_to: str | None = None
    slack_enabled: bool | None = None
    slack_webhook_url: str | None = None
    clear_slack_webhook: bool = False
    notion_enabled: bool | None = None
    notion_parent_page_id: str | None = None
    notion_token: str | None = None
    clear_notion_token: bool = False


class IntegrationActionResponse(BaseModel):
    status: str
    provider: str
    detail: str | None = None
    url: str | None = None
    notion_page_id: str | None = None
    blocks_count: int | None = None



