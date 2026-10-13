"""
EchoTag — Pydantic schemas for API request/response.
"""
from datetime import datetime

from pydantic import BaseModel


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


class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str
    speaker: str | None = None


class Chapter(BaseModel):
    start: float
    end: float
    title: str
    summary: str
    sentence_indices: list[int] = []


class DeadAirSpan(BaseModel):
    start: float
    end: float


class PipelineOptions(BaseModel):
    whisper_model: str = "small"
    enable_diarization: bool = True
    enable_speaker_turns: bool = True
    enable_chaptering: bool = True
    enable_fillers: bool = True
    task: str = "transcribe"


class ActionItem(BaseModel):
    id: str
    task: str
    owner: str = "Team"
    completed: bool = False


class JobResult(BaseModel):
    job_id: str
    filename: str
    title: str | None = None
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


class JobSummaryItem(BaseModel):
    job_id: str
    filename: str
    title: str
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
    chapters: list[Chapter]


class UpdateTranscriptRequest(BaseModel):
    transcript: list[TranscriptSegment]


class RenameSpeakerRequest(BaseModel):
    old_speaker: str
    new_speaker: str


class AskQuestionRequest(BaseModel):
    question: str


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


class SemanticSearchResult(BaseModel):
    job_id: str
    title: str
    filename: str
    timestamp: float
    time_formatted: str
    speaker: str | None = None
    snippet: str
    score: float
    type: str = "transcript"


class SemanticSearchResponse(BaseModel):
    query: str
    results: list[SemanticSearchResult] = []


class SignUpRequest(BaseModel):
    name: str
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


class UserResponse(BaseModel):
    user_id: str
    email: str
    name: str
    tier: str = "Pro"
    avatar_url: str | None = None
    created_at: datetime | None = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class UpdateProgressRequest(BaseModel):
    position: float


class UpdateProfileRequest(BaseModel):
    name: str


class UpdateTitleRequest(BaseModel):
    title: str


class UpdateActionItemRequest(BaseModel):
    done: bool



