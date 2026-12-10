"""
EchoTag — Pydantic validation schemas for Lens LLM & Generator outputs.

All structured lens outputs (Study, Meeting, Podcast) pass through these models
so invalid LLM payloads trigger a single retry and clean local fallback.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, ValidationInfo, field_validator

LensName = Literal["overview", "study", "meeting", "podcast"]


class NoteSectionModel(BaseModel):
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    heading: str = Field(min_length=1)
    time_range: str = ""
    bullets: list[str] = Field(min_length=1)


class GlossaryTermModel(BaseModel):
    term: str = Field(min_length=1)
    definition: str = Field(min_length=1)
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)


class ConceptCardModel(BaseModel):
    concept: str = Field(min_length=1)
    simple_explanation: str = Field(min_length=1)
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    timestamp: float = Field(ge=0.0)
    time_formatted: str = "00:00"
    speaker: str = "Speaker"


class CueCardModel(BaseModel):
    id: str = Field(min_length=1)
    front: str = Field(min_length=1)
    back: str = Field(min_length=1)
    hint: str = ""
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    timestamp: float = Field(ge=0.0)
    speaker: str = "Speaker"


class McqQuestionModel(BaseModel):
    id: str = Field(min_length=1)
    question: str = Field(min_length=1)
    options: list[str]
    correct_index: int = Field(ge=0, le=3)
    explanation: str
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    timestamp: float = Field(ge=0.0)

    @field_validator("options")
    @classmethod
    def check_four_nonempty_options(cls, v: list[str]) -> list[str]:
        cleaned = [str(opt).strip() for opt in v if str(opt).strip()]
        if len(v) != 4 or len(cleaned) != 4:
            raise ValueError("MCQ must contain exactly 4 non-empty options.")
        return cleaned

    @field_validator("explanation")
    @classmethod
    def check_explanation_nonempty(cls, v: str) -> str:
        text = str(v).strip()
        if not text:
            raise ValueError("MCQ explanation must be non-empty.")
        return text

    @field_validator("timestamp")
    @classmethod
    def check_timestamp_bounds(cls, v: float, info: ValidationInfo) -> float:
        max_dur = (info.context or {}).get("max_duration")
        if max_dur is not None and max_dur > 0 and v > float(max_dur) + 0.5:
            raise ValueError(f"MCQ timestamp {v} exceeds recording duration {max_dur}.")
        return float(v)


class QaPairModel(BaseModel):
    id: str = Field(min_length=1)
    question: str = Field(min_length=1)
    answer: str = Field(min_length=1)
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    timestamp: float = Field(ge=0.0)
    time_formatted: str = "00:00"
    topic: str = ""


class ChapterStudyBatchModel(BaseModel):
    """Per-chapter LLM response payload validated with Pydantic."""
    simple_explanation: str = Field(min_length=1)
    key_takeaways: list[str] = Field(min_length=1)
    note_bullets: list[str] = Field(min_length=1)
    key_terms: list[dict[str, str]] = Field(default_factory=list)
    cue_cards: list[CueCardModel] = Field(min_length=1)
    mcq_questions: list[McqQuestionModel] = Field(min_length=1)
    qa_pairs: list[QaPairModel] = Field(min_length=1)


# ── Meeting Lens Models ────────────────────────────────────────────────────────

class MeetingDecisionModel(BaseModel):
    id: str = Field(min_length=1)
    decision: str = Field(min_length=1)
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    speaker: str = "Speaker"


class MeetingActionItemModel(BaseModel):
    id: str = Field(min_length=1)
    task: str = Field(min_length=1)
    owner: str = "Team"
    due_date: str | None = None
    completed: bool = False
    done: bool = False
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)


class MeetingFollowUpModel(BaseModel):
    id: str = Field(min_length=1)
    topic: str = Field(min_length=1)
    details: str = Field(min_length=1)
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)


class ChapterMeetingBatchModel(BaseModel):
    decisions: list[MeetingDecisionModel] = Field(default_factory=list)
    action_items: list[MeetingActionItemModel] = Field(default_factory=list)
    follow_ups: list[MeetingFollowUpModel] = Field(default_factory=list)
    minutes_paragraph: str = Field(min_length=1)


# ── Podcast Lens Models ────────────────────────────────────────────────────────

class PodcastQuoteModel(BaseModel):
    id: str = Field(min_length=1)
    quote: str = Field(min_length=1)
    speaker: str = "Host"
    chapter_id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    timestamp: float = Field(ge=0.0)
    time_formatted: str = "00:00"


class ChapterPodcastBatchModel(BaseModel):
    chapter_note: str = Field(min_length=1)
    quotable_moments: list[PodcastQuoteModel] = Field(default_factory=list)
