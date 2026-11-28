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

    # ── Upload Guards ─────────────────────────────────────────────────────────
    MAX_UPLOAD_SIZE_MB: int = 500
    # Hard ceiling on audio duration. Files beyond this get an explicit error.
    MAX_DURATION_S: int = 7200  # 2 hours

    # ── Highlight Clip ────────────────────────────────────────────────────────
    # Maximum duration for the auto-generated highlight clip (seconds).
    HIGHLIGHT_DURATION_S: float = 120.0  # 2 minutes

    # ── Job Cleanup ───────────────────────────────────────────────────────────
    # Jobs older than this are deleted by the scheduled cleanup task.
    JOB_TTL_DAYS: int = 7

    # ── Rate Limiting ─────────────────────────────────────────────────────────
    RATE_LIMIT: str = "10/minute"  # slowapi format

    # ── Authentication ────────────────────────────────────────────────────────
    JWT_SECRET: str = "echotag-super-secret-jwt-key-2026-acoustic-intelligence"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days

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
