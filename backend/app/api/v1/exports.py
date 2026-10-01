"""
EchoTag — Export endpoints.

Generates downloadable transcript files in standard subtitle/document formats:
  - SRT (SubRip — most universal subtitle format)
  - VTT (WebVTT — HTML5 native)
  - TXT (plain text with timestamps)
  - JSON (raw structured data)

All routes are mounted at /api/v1/export/...
"""
from __future__ import annotations

import json
from typing import Dict, List

from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse, JSONResponse

from app.models.job import get_job

router = APIRouter(prefix="/export", tags=["export"])


# ── Format converters ─────────────────────────────────────────────────────────

def _format_srt_time(seconds: float) -> str:
    """Convert seconds to SRT timestamp format: HH:MM:SS,mmm"""
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    ms = int((seconds % 1) * 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _format_vtt_time(seconds: float) -> str:
    """Convert seconds to VTT timestamp format: HH:MM:SS.mmm"""
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    ms = int((seconds % 1) * 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def _to_srt(transcript: List[Dict]) -> str:
    """Convert transcript segments to SRT format."""
    lines = []
    for i, seg in enumerate(transcript, 1):
        lines.append(str(i))
        lines.append(f"{_format_srt_time(seg['start'])} --> {_format_srt_time(seg['end'])}")
        lines.append(seg["text"])
        lines.append("")
    return "\n".join(lines)


def _to_vtt(transcript: List[Dict]) -> str:
    """Convert transcript segments to WebVTT format."""
    lines = ["WEBVTT", ""]
    for i, seg in enumerate(transcript, 1):
        lines.append(str(i))
        lines.append(f"{_format_vtt_time(seg['start'])} --> {_format_vtt_time(seg['end'])}")
        lines.append(seg["text"])
        lines.append("")
    return "\n".join(lines)


def _to_txt(transcript: List[Dict], chapters: List[Dict] = None) -> str:
    """Convert transcript to timestamped plain text with chapter headings."""
    lines = []

    # Build a map: sentence index → chapter
    chapter_starts = {}
    if chapters:
        for ch in chapters:
            if ch.get("sentence_indices"):
                chapter_starts[ch["sentence_indices"][0]] = ch

    for i, seg in enumerate(transcript):
        # Insert chapter header
        if i in chapter_starts:
            ch = chapter_starts[i]
            lines.append("")
            lines.append(f"═══ {ch.get('title', 'Untitled Section')} ═══")
            if ch.get("summary"):
                lines.append(f"    {ch['summary']}")
            lines.append("")

        m = int(seg["start"] // 60)
        s = int(seg["start"] % 60)
        lines.append(f"[{m:02d}:{s:02d}]  {seg['text']}")

    return "\n".join(lines)


# ── Endpoints ─────────────────────────────────────────────────────────────────

async def _get_job_or_404(job_id: str):
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job["status"] != "done":
        raise HTTPException(status_code=409, detail="Job is not finished processing yet.")
    return job


@router.get("/{job_id}/srt")
async def export_srt(job_id: str):
    """Download transcript as SRT subtitle file."""
    job = await _get_job_or_404(job_id)
    content = _to_srt(job["transcript"])
    filename = f"{job.get('filename', 'transcript').rsplit('.', 1)[0]}.srt"
    return PlainTextResponse(
        content=content,
        media_type="application/x-subrip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{job_id}/vtt")
async def export_vtt(job_id: str):
    """Download transcript as WebVTT subtitle file."""
    job = await _get_job_or_404(job_id)
    content = _to_vtt(job["transcript"])
    filename = f"{job.get('filename', 'transcript').rsplit('.', 1)[0]}.vtt"
    return PlainTextResponse(
        content=content,
        media_type="text/vtt",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{job_id}/txt")
async def export_txt(job_id: str):
    """Download transcript as plain text with timestamps and chapter headings."""
    job = await _get_job_or_404(job_id)
    content = _to_txt(job["transcript"], job.get("chapters"))
    filename = f"{job.get('filename', 'transcript').rsplit('.', 1)[0]}.txt"
    return PlainTextResponse(
        content=content,
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{job_id}/json")
async def export_json(job_id: str):
    """Download full results as JSON."""
    job = await _get_job_or_404(job_id)
    export_data = {
        "filename": job.get("filename"),
        "transcript": job.get("transcript", []),
        "chapters": job.get("chapters", []),
        "filler_timestamps": job.get("filler_timestamps", []),
        "dead_air_timestamps": job.get("dead_air_timestamps", []),
    }
    filename = f"{job.get('filename', 'echotag').rsplit('.', 1)[0]}.json"
    return JSONResponse(
        content=export_data,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
