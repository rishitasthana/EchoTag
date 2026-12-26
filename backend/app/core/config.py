"""
EchoTag — Central configuration.
All tunable constants live here, driven by environment variables / .env file.
No magic numbers anywhere else in the codebase.
"""
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ── Database ──────────────────────────────────────────────────────────────
    MONGO_URI: str = "mongodb://localhost:27017"
    MONGO_DB_NAME: str = "echotag"

    # ── Queue ─────────────────────────────────────────────────────────────────
    REDIS_URL: str = "redis://localhost:6379/0"

    # ── Storage ───────────────────────────────────────────────────────────────
    UPLOAD_DIR: Path = Path("./uploads")
    BENCHMARK_RESULTS_PATH: Path = Path("./benchmark_results.json")

    # ── Whisper (ASR) ─────────────────────────────────────────────────────────
    # "small" is the default — better accuracy for technical/accented speech.
    # "base" is faster but noticeably worse on lectures. Configurable via .env.
    WHISPER_MODEL_SIZE: str = "small"
    WHISPER_DEVICE: str = "cpu"
    WHISPER_COMPUTE_TYPE: str = "int8"

    # ── Chapter Segmentation ──────────────────────────────────────────────────
    # Adaptive threshold: boundary where similarity < Nth percentile of this
    # audio's own similarity distribution (not a global constant).
    SIMILARITY_PERCENTILE: int = 25
    # Half-width of the sliding window used when averaging embeddings.
    SENTENCE_WINDOW: int = 3
    # Chapters shorter than this (seconds) are merged into a neighbour.
    MIN_CHAPTER_DURATION: int = 30

    # ── Dead Air Detection ────────────────────────────────────────────────────
    # dB below reference to treat as silence.
    SILENCE_THRESHOLD_DB: int = 40
    # Minimum silence stretch (seconds) to flag as "dead air".
    MIN_SILENCE_DURATION_S: float = 2.0

    # ── Upload Guards & Quotas ─────────────────────────────────────────────────
    MAX_UPLOAD_SIZE_MB: int = 500
    # Hard ceiling on audio duration. Files beyond this get an explicit error.
    MAX_DURATION_S: int = 14400  # 4 hours
    USER_MAX_JOBS_PER_DAY: int = 100
    USER_MAX_CONCURRENT_JOBS: int = 5
    USER_MAX_STORAGE_MB: int = 2048
    FFMPEG_TIMEOUT_S: int = 300
    FFMPEG_THREADS: int = 2
    ENABLE_CLAMAV: bool = False
    CLAMAV_HOST: str = "127.0.0.1"
    CLAMAV_PORT: int = 3310
    MAX_ARCHIVE_ENTRIES: int = 50
    MAX_ARCHIVE_UNCOMPRESSED_MB: int = 100

    # ── Highlight Clip ────────────────────────────────────────────────────────
    # Maximum duration for the auto-generated highlight clip (seconds).
    HIGHLIGHT_DURATION_S: float = 120.0  # 2 minutes
    MAX_CLIP_DURATION_S: float = 600.0   # 10 minutes hard cap for on-demand clips
    DENSITY_WINDOW_S: float = 30.0       # Window size for scrubber density heatmap

    # ── Job Cleanup ───────────────────────────────────────────────────────────
    # Jobs older than this are deleted by the scheduled cleanup task.
    JOB_TTL_DAYS: int = 7

    # ── Rate Limiting ─────────────────────────────────────────────────────────
    RATE_LIMIT: str = "10/minute"  # slowapi format
    LENS_RATE_LIMIT_PER_MIN: int = 15
    AUTH_RATE_LIMIT_PER_MIN: int = 20
    ASK_RATE_LIMIT_PER_MIN: int = 30
    STREAM_TOKEN_RATE_LIMIT_PER_MIN: int = 60

    # ── Authentication ────────────────────────────────────────────────────────
    ENVIRONMENT: str = "development"  # development | test | production
    JWT_SECRET: str = "echotag-super-secret-jwt-key-2026-acoustic-intelligence"
    JWT_ALGORITHM: str = "HS256"
    JWT_ISSUER: str = "echotag"
    JWT_AUDIENCE: str = "echotag-api"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    REFRESH_COOKIE_NAME: str = "echotag_refresh"
    CSRF_COOKIE_NAME: str = "echotag_csrf"
    LOGIN_LOCKOUT_THRESHOLD: int = 5
    LOGIN_LOCKOUT_SECONDS: int = 300
    ENABLE_TOTP: bool = False
    TOTP_ISSUER: str = "EchoTag"
    GOOGLE_CLIENT_ID: str = ""  # Web OAuth client ID; blank disables Google sign-in
    STREAM_MEDIA_TOKEN_TTL_SECONDS: int = 300       # 5 min capability token for media Range streaming
    STREAM_WS_TOKEN_TTL_SECONDS: int = 60           # 60s single-use token for Live WebSocket

    # ── Optional Cloud AI Keys (Hybrid Mode) ─────────────────────────────────
    # If set in .env, enables LLM-enhanced explanations, notes, cue cards & MCQs.
    # Leave blank to run 100% locally/offline with built-in NLP models.
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.6-flash"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"

    # ── Knowledge Layer & Optional NLP Flags (Phase 6 & 8) ────────────────────
    ENABLE_SPACY_NER: bool = False
    SPACY_MODEL: str = "en_core_web_sm"
    # Voice model for speaker labels. Get it with: python -m scripts.download_speaker_model
    # Without the file, speakers are guessed from pauses.
    SPEAKER_MODEL_PATH: Path = (
        Path(__file__).resolve().parents[2] / "models" / "wespeaker_en_voxceleb_CAM++.onnx"
    )
    ENABLE_PYANNOTE: bool = False
    HF_TOKEN: str = ""
    ENABLE_SENTIMENT_MODEL: bool = False
    WHISPER_PROMPT_MAX_CHARS: int = 600
    RELATED_CHAPTERS_MIN_SCORE: float = 0.30
    RELATED_CHAPTERS_TOP_N: int = 5

    # ── Automation, RSS & Integrations (Phase 9) ──────────────────────────────
    API_KEY_RATE_LIMIT_PER_MIN: int = 60
    RSS_MAX_FEEDS_PER_USER: int = 10
    RSS_MAX_EPISODES_PER_POLL: int = 3
    RSS_POLL_INTERVAL_MINUTES: int = 15
    WATCH_DIR: str = ""
    INTEGRATIONS_SECRET: str = ""
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""
    SMTP_USE_TLS: bool = True
    SLACK_DEFAULT_WEBHOOK_URL: str = ""
    NOTION_API_KEY: str = ""
    NOTION_DEFAULT_PARENT_PAGE_ID: str = ""

    # ── Live WebSocket Capture (Phase 10) ─────────────────────────────────────
    LIVE_WHISPER_MODEL_SIZE: str = "tiny"
    LIVE_MAX_CONCURRENT_SESSIONS: int = 2
    LIVE_MAX_DURATION_S: int = 1800  # 30 minutes
    LIVE_SAMPLE_RATE: int = 16000
    LIVE_CHUNK_STEP_S: float = 2.0

    # ── CORS ──────────────────────────────────────────────────────────────────
    CORS_ORIGINS: list[str] = ["http://localhost:5173"]

    @field_validator("UPLOAD_DIR", mode="before")
    @classmethod
    def ensure_upload_dir(cls, v: str) -> Path:
        path = Path(v)
        path.mkdir(parents=True, exist_ok=True)
        return path


# Single global instance — import this everywhere.
settings = Settings()
