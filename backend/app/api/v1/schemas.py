"""
EchoTag — Pydantic schemas for API request/response.
"""
from datetime import datetime

from pydantic import BaseModel


class UploadResponse(BaseModel):
    job_id: str
    message: str = "Job queued for processing"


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
    sentence_indices: list[int]


class DeadAirSpan(BaseModel):
    start: float
    end: float


class JobResult(BaseModel):
    job_id: str
    filename: str
    upload_time: datetime
    status: str
    error: str | None = None
    transcript: list[TranscriptSegment] = []
    chapters: list[Chapter] = []
    filler_timestamps: list[float] = []
    dead_air_timestamps: list[DeadAirSpan] = []
    highlight_clip_path: str | None = None


class UpdateChaptersRequest(BaseModel):
    chapters: list[Chapter]


