"""
EchoTag — Pydantic schemas for API request/response.
"""
from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel


class UploadResponse(BaseModel):
    job_id: str
    message: str = "Job queued for processing"


class StatusResponse(BaseModel):
    job_id: str
    status: str
    error: Optional[str] = None


class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str
    speaker: Optional[str] = None


class Chapter(BaseModel):
    start: float
    end: float
    title: str
    summary: str
    sentence_indices: List[int]


class DeadAirSpan(BaseModel):
    start: float
    end: float


class JobResult(BaseModel):
    job_id: str
    filename: str
    upload_time: datetime
    status: str
    error: Optional[str] = None
    transcript: List[TranscriptSegment] = []
    chapters: List[Chapter] = []
    filler_timestamps: List[float] = []
    highlight_clip_path: Optional[str] = None


class UpdateChaptersRequest(BaseModel):
    chapters: List[Chapter]


