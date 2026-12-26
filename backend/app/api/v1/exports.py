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

import base64
import html
import io
from urllib.parse import quote

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pipeline.lens_heuristic import generate_lens_output
from pipeline.pii_redaction import redact_job_payload
from pipeline.study_generator import generate_study_guide

from app.api.v1.auth import resolve_authorized_job
from app.core.storage import resolve_thumbnail_path
from app.models.job import get_job

router = APIRouter(prefix="/export", tags=["export"])
_bearer_scheme = HTTPBearer(auto_error=False)


def _apply_redaction(job: dict, redact: bool) -> tuple[dict, int]:
    """Return `(job_view, redacted_count)` without mutating stored job data."""
    if not redact:
        return job, 0
    redacted = redact_job_payload(job)
    cnt = int(((redacted.get("pii_redaction") or {}).get("counts") or {}).get("total", 0))
    return redacted, cnt


def _redaction_headers(base_headers: dict[str, str], count: int, redact: bool) -> dict[str, str]:
    headers = dict(base_headers)
    if redact:
        headers["X-PII-Redacted-Count"] = str(count)
    return headers


async def _get_authorized_export_job(
    job_id: str,
    token: str | None = None,
    stream_token: str | None = None,
    share_token: str | None = None,
    credentials: HTTPAuthorizationCredentials | None = None,
    x_api_key: str | None = None,
) -> dict:
    """Enforce owner (Bearer JWT or `X-API-Key`) or `share_token` authorization and completion for exports."""
    job = await resolve_authorized_job(
        job_id,
        allow_share_token=True,
        allow_stream_token=False,
        require_scope="read",
        token=token,
        stream_token=stream_token,
        share_token=share_token,
        credentials=credentials,
        api_key=x_api_key,
    )
    if job.get("status") != "done":
        raise HTTPException(status_code=409, detail="Job is not finished processing yet.")
    return job


async def _authorized_export_job_dep(
    job_id: str,
    token: str | None = Query(None),
    stream_token: str | None = Query(None),
    share_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
) -> dict:
    """FastAPI dependency binding auth + ownership/share_token checks to all export routes."""
    return await _get_authorized_export_job(
        job_id,
        token=token,
        stream_token=stream_token,
        share_token=share_token,
        credentials=credentials,
        x_api_key=x_api_key,
    )


def _safe_file_stem(job: dict, default_stem: str) -> str:
    base = (job.get("title") or job.get("filename") or default_stem).rsplit(".", 1)[0]
    cleaned = "".join(c if c.isalnum() or c in ("-", "_", " ") else "_" for c in base).strip()
    return cleaned or default_stem


def _attachment(filename: str) -> str:
    """Content-Disposition value. Headers are latin-1, so names outside ASCII are encoded (RFC 6266)."""
    if filename.isascii() and filename.isprintable() and not set(filename) & {'"', "\\"}:
        return f'attachment; filename="{filename}"'
    return f"attachment; filename*=utf-8''{quote(filename, safe='')}"


def _cue_cards(job: dict) -> list[dict]:
    items = _get_or_build_lens_items(job, "study")
    return items.get("cue_cards") or []


def _to_cards_txt(job: dict) -> str:
    """One card per line, question and answer separated by a tab: the format Anki and Quizlet both import."""
    def clean(value: object) -> str:
        return " ".join(str(value or "").split())

    return "".join(f"{clean(c.get('front'))}\t{clean(c.get('back'))}\n" for c in _cue_cards(job))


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


def _to_srt(transcript: list[dict]) -> str:
    """Convert transcript segments to SRT format."""
    lines = []
    for i, seg in enumerate(transcript, 1):
        lines.append(str(i))
        lines.append(f"{_format_srt_time(seg['start'])} --> {_format_srt_time(seg['end'])}")
        lines.append(seg["text"])
        lines.append("")
    return "\n".join(lines)


def _to_vtt(transcript: list[dict]) -> str:
    """Convert transcript segments to WebVTT format."""
    lines = ["WEBVTT", ""]
    for i, seg in enumerate(transcript, 1):
        lines.append(str(i))
        lines.append(f"{_format_vtt_time(seg['start'])} --> {_format_vtt_time(seg['end'])}")
        lines.append(seg["text"])
        lines.append("")
    return "\n".join(lines)


def _to_markdown(job: dict) -> str:
    """Generate a clean, structured Markdown study & executive note."""
    filename = job.get("filename", "Audio Recording")
    title = job.get("title") or filename.rsplit(".", 1)[0]
    chapters = job.get("chapters", [])
    transcript = job.get("transcript", [])
    guide = job.get("study_guide") or generate_study_guide(job)
    explanation = guide.get("explanation") or {}
    notes = guide.get("study_notes") or {}
    cue_cards = guide.get("cue_cards") or []
    mcqs = guide.get("mcq_questions") or []
    upload_time = job.get("upload_time")
    date_str = upload_time.strftime("%B %d, %Y") if hasattr(upload_time, "strftime") else "Recent"

    lines = [
        f"# {title}",
        f"*Generated by EchoTag Study & Audio Intelligence - {date_str}*",
        "",
        "---",
        "",
        "## Easy Explanation & Overview",
        explanation.get("simple_summary") or job.get("summary") or "Structured study brief.",
        "",
    ]

    if explanation.get("key_takeaways"):
        lines.append("### Key Takeaways")
        for tk in explanation["key_takeaways"]:
            lines.append(f"- {tk}")
        lines.append("")

    if notes.get("sections"):
        lines.append("## AI Study Notes")
        for sec in notes["sections"]:
            lines.append(f"### {sec.get('heading', 'Section')}")
            for b in sec.get("bullets") or []:
                lines.append(f"- {b}")
            lines.append("")

    lines.extend([
        "## Semantic Chapters & Key Insights",
        "",
    ])

    for i, ch in enumerate(chapters, 1):
        start_m = int(ch.get("start", 0) // 60)
        start_s = int(ch.get("start", 0) % 60)
        end_m = int(ch.get("end", 0) // 60)
        end_s = int(ch.get("end", 0) % 60)
        ch_title = ch.get("title", f"Chapter {i}")

        lines.append(f"### {i}. {ch_title} `({start_m:02d}:{start_s:02d} - {end_m:02d}:{end_s:02d})`")
        if ch.get("summary"):
            lines.append(f"> {ch['summary']}")
            lines.append("")

    if cue_cards:
        lines.append("## Cue Cards (Flashcards)")
        for idx, c in enumerate(cue_cards, 1):
            lines.append(f"{idx}. **Prompt:** {c.get('front', '')}")
            lines.append(f"   **Answer:** {c.get('back', '')}")
        lines.append("")

    if mcqs:
        lines.append("## Multiple Choice Practice Quiz")
        letters = ["A", "B", "C", "D"]
        for idx, q in enumerate(mcqs, 1):
            lines.append(f"**Q{idx}. {q.get('question', '')}**")
            for o_idx, opt in enumerate(q.get("options") or []):
                letter = letters[o_idx] if o_idx < len(letters) else str(o_idx + 1)
                lines.append(f"- {letter}. {opt}")
            corr = letters[int(q.get("correct_index") or 0)] if q.get("options") else "A"
            lines.append(f"- *Answer:* {corr} ({q.get('explanation', '')})")
            lines.append("")

    lines.extend([
        "## Complete Transcript",
        "",
    ])

    for seg in transcript:
        m = int(seg.get("start", 0) // 60)
        s = int(seg.get("start", 0) % 60)
        spk = seg.get("speaker") or "Speaker"
        lines.append(f"- **`[{m:02d}:{s:02d}]` {spk}**: {seg.get('text', '')}")

    lines.append("")
    return "\n".join(lines)


def _to_txt(transcript: list[dict], chapters: list[dict] | None = None) -> str:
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
async def export_srt(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download transcript as SRT subtitle file."""
    job, r_count = _apply_redaction(raw_job, redact)
    content = _to_srt(job["transcript"])
    filename = f"{job.get('filename', 'transcript').rsplit('.', 1)[0]}.srt"
    return PlainTextResponse(
        content=content,
        media_type="application/x-subrip",
        headers=_redaction_headers({"Content-Disposition": _attachment(filename)}, r_count, redact),
    )


@router.get("/{job_id}/vtt")
async def export_vtt(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download transcript as WebVTT subtitle file."""
    job, r_count = _apply_redaction(raw_job, redact)
    content = _to_vtt(job["transcript"])
    filename = f"{job.get('filename', 'transcript').rsplit('.', 1)[0]}.vtt"
    return PlainTextResponse(
        content=content,
        media_type="text/vtt",
        headers=_redaction_headers({"Content-Disposition": _attachment(filename)}, r_count, redact),
    )


@router.get("/{job_id}/txt")
async def export_txt(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download transcript as plain text with timestamps and chapter headings."""
    job, r_count = _apply_redaction(raw_job, redact)
    content = _to_txt(job["transcript"], job.get("chapters"))
    filename = f"{job.get('filename', 'transcript').rsplit('.', 1)[0]}.txt"
    return PlainTextResponse(
        content=content,
        media_type="text/plain; charset=utf-8",
        headers=_redaction_headers({"Content-Disposition": _attachment(filename)}, r_count, redact),
    )


@router.get("/{job_id}/md")
async def export_markdown(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download executive notes and transcript in structured GitHub Flavored Markdown."""
    job, r_count = _apply_redaction(raw_job, redact)
    content = _to_markdown(job)
    filename = f"{job.get('filename', 'notes').rsplit('.', 1)[0]}_notes.md"
    return PlainTextResponse(
        content=content,
        media_type="text/markdown; charset=utf-8",
        headers=_redaction_headers({"Content-Disposition": _attachment(filename)}, r_count, redact),
    )


def _to_html(job: dict) -> str:
    """Render a clean, styled HTML executive document suitable for saving or Print to PDF."""
    filename = job.get("filename", "Audio Recording")
    title = html.escape(job.get("title") or filename.rsplit(".", 1)[0])
    chapters = job.get("chapters", [])
    transcript = job.get("transcript", [])
    upload_time = job.get("upload_time")
    date_str = upload_time.strftime("%B %d, %Y") if hasattr(upload_time, "strftime") else "Recent"
    lang = job.get("language") or "en"
    lang_str = f"Language: {lang.upper()}"

    chapters_html = ""
    for i, ch in enumerate(chapters, 1):
        start_m = int(ch.get("start", 0) // 60)
        start_s = int(ch.get("start", 0) % 60)
        end_m = int(ch.get("end", 0) // 60)
        end_s = int(ch.get("end", 0) % 60)
        ch_title = html.escape(ch.get("title") or f"Chapter {i}")
        ch_sum = html.escape(ch.get("summary") or "")
        thumb_img_html = ""
        thumb_file = resolve_thumbnail_path(job.get("job_id", ""), ch.get("thumbnail_path"))
        if thumb_file is not None:
            mime = "image/jpeg" if thumb_file.suffix.lower() in (".jpg", ".jpeg") else "image/png"
            b64 = base64.b64encode(thumb_file.read_bytes()).decode("ascii")
            thumb_img_html = f'<img class="chapter-thumb" src="data:{mime};base64,{b64}" alt="{ch_title}" />'
        chapters_html += f"""
        <div class="chapter-card">
          <div class="chapter-row">
            {thumb_img_html}
            <div class="chapter-body">
              <div class="chapter-header">
                <span class="chapter-num">#{i}</span>
                <span class="chapter-title">{ch_title}</span>
                <span class="time-badge">{start_m:02d}:{start_s:02d} – {end_m:02d}:{end_s:02d}</span>
              </div>
              <div class="chapter-summary">{ch_sum}</div>
            </div>
          </div>
        </div>
        """

    transcript_html = ""
    for seg in transcript:
        m = int(seg.get("start", 0) // 60)
        s = int(seg.get("start", 0) % 60)
        spk = html.escape(seg.get("speaker") or "Speaker")
        transcript_html += f"""
        <div class="transcript-row">
          <span class="time-tag">[{m:02d}:{s:02d}]</span>
          <span class="speaker-tag">{spk}:</span>
          <span class="text-content">{html.escape(seg.get('text') or '')}</span>
        </div>
        """

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>{title} — EchoTag Executive Summary</title>
  <style>
    @page {{ margin: 20mm; }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.6;
      color: #1e293b;
      background: #f8fafc;
      padding: 40px;
      margin: 0;
    }}
    .container {{
      max-width: 860px;
      margin: 0 auto;
      background: #ffffff;
      padding: 48px;
      border-radius: 12px;
      box-shadow: 0 4px 20px rgba(0,0,0,0.06);
    }}
    .brand {{
      display: flex;
      align-items: center;
      gap: 10px;
      color: #7c3aed;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      margin-bottom: 24px;
    }}
    h1 {{
      font-size: 28px;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 8px 0;
    }}
    .meta-bar {{
      display: flex;
      gap: 16px;
      font-size: 13px;
      color: #64748b;
      margin-bottom: 32px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 16px;
    }}
    h2 {{
      font-size: 20px;
      font-weight: 700;
      color: #334155;
      margin-top: 36px;
      margin-bottom: 16px;
      border-bottom: 2px solid #ede9fe;
      padding-bottom: 8px;
    }}
    .chapter-card {{
      background: #faf5ff;
      border: 1px solid #e9d5ff;
      border-radius: 8px;
      padding: 18px 20px;
      margin-bottom: 14px;
    }}
    .chapter-row {{
      display: flex;
      gap: 16px;
      align-items: flex-start;
    }}
    .chapter-thumb {{
      width: 140px;
      height: 80px;
      object-fit: cover;
      border-radius: 6px;
      flex-shrink: 0;
      border: 1px solid #d8b4fe;
    }}
    .chapter-body {{
      flex: 1;
      min-width: 0;
    }}
    .chapter-header {{
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
    }}
    .chapter-num {{
      font-weight: 800;
      color: #7c3aed;
    }}
    .chapter-title {{
      font-weight: 700;
      color: #1e1b4b;
      font-size: 16px;
      flex: 1;
    }}
    .time-badge {{
      background: #ddd6fe;
      color: #5b21b6;
      font-size: 12px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 4px;
      font-family: monospace;
    }}
    .chapter-summary {{
      color: #475569;
      font-size: 14px;
    }}
    .transcript-row {{
      display: flex;
      gap: 12px;
      padding: 6px 0;
      border-bottom: 1px solid #f1f5f9;
      font-size: 14px;
    }}
    .time-tag {{
      font-family: monospace;
      color: #94a3b8;
      font-size: 12px;
      min-width: 60px;
    }}
    .speaker-tag {{
      font-weight: 700;
      color: #6b21a8;
      min-width: 90px;
    }}
    .text-content {{
      color: #334155;
      flex: 1;
    }}
    @media print {{
      body {{ background: white; padding: 0; }}
      .container {{ box-shadow: none; padding: 0; max-width: 100%; }}
      .no-print {{ display: none; }}
    }}
  </style>
</head>
<body>
  <div class="container">
    <div class="brand">EchoTag Audio Intelligence</div>
    <h1>{title}</h1>
    <div class="meta-bar">
      <span>Date: {date_str}</span>
      <span>{lang_str}</span>
      <span>Chapters: {len(chapters)}</span>
    </div>

    <h2>Executive Chapters & Summary</h2>
    {chapters_html}

    <h2>Dialogue Transcript</h2>
    {transcript_html}
  </div>
</body>
</html>"""


@router.get("/{job_id}/html")
async def export_html(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download or view printable executive HTML summary (Print to PDF)."""
    job, r_count = _apply_redaction(raw_job, redact)
    content = _to_html(job)
    return HTMLResponse(content=content, headers=_redaction_headers({}, r_count, redact))


@router.get("/{job_id}/json")
async def export_json(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download full results as JSON."""
    job, r_count = _apply_redaction(raw_job, redact)
    guide = job.get("study_guide") or generate_study_guide(job)
    clean_transcript = [
        {k: v for k, v in s.items() if k != "embedding"}
        for s in (job.get("transcript") or [])
    ]
    clean_chapters = [
        {k: v for k, v in c.items() if k != "embedding"}
        for c in (job.get("chapters") or [])
    ]
    export_data = {
        "title": job.get("title") or job.get("filename"),
        "filename": job.get("filename"),
        "transcript": clean_transcript,
        "chapters": clean_chapters,
        "study_guide": guide,
        "action_items": job.get("action_items", []),
    }
    if redact:
        export_data["pii_redaction"] = job.get("pii_redaction") or {}
    filename = f"{job.get('filename', 'echotag').rsplit('.', 1)[0]}.json"
    return JSONResponse(
        content=export_data,
        headers=_redaction_headers({"Content-Disposition": _attachment(filename)}, r_count, redact),
    )


def _to_pptx_bytes(job: dict) -> bytes:
    """Build a styled PowerPoint (.pptx) deck from the recording's study guide & chapters."""
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.util import Inches, Pt

    guide = job.get("study_guide") or generate_study_guide(job)
    slides_spec = guide.get("ppt_slides") or []
    chapters_by_id = {ch.get("chapter_id"): ch for ch in (job.get("chapters") or []) if ch.get("chapter_id")}
    job_id = job.get("job_id") or ""
    title = job.get("title") or (job.get("filename") or "Audio Study Presentation").rsplit(".", 1)[0]

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank_layout = prs.slide_layouts[6]

    bg_color = RGBColor(0x0D, 0x0E, 0x15)
    accent_purple = RGBColor(0xAB, 0x73, 0xFF)
    accent_green = RGBColor(0x53, 0xE0, 0x76)
    text_light = RGBColor(0xF3, 0xF4, 0xF8)
    text_muted = RGBColor(0xB4, 0xB8, 0xC8)

    def _style_bg(slide):
        fill = slide.background.fill
        fill.solid()
        fill.fore_color.rgb = bg_color

    # Cover Slide
    cover = prs.slides.add_slide(blank_layout)
    _style_bg(cover)

    badge_box = cover.shapes.add_textbox(Inches(0.9), Inches(1.3), Inches(11.5), Inches(0.5))
    bp = badge_box.text_frame.paragraphs[0]
    bp.text = "ECHOTAG STUDY & INTELLIGENCE DECK"
    bp.font.size = Pt(14)
    bp.font.bold = True
    bp.font.color.rgb = accent_green

    title_box = cover.shapes.add_textbox(Inches(0.9), Inches(2.0), Inches(11.5), Inches(2.0))
    title_tf = title_box.text_frame
    title_tf.word_wrap = True
    tp = title_tf.paragraphs[0]
    tp.text = title
    tp.font.size = Pt(40)
    tp.font.bold = True
    tp.font.color.rgb = text_light

    sub_box = cover.shapes.add_textbox(Inches(0.9), Inches(4.2), Inches(11.5), Inches(1.5))
    sub_tf = sub_box.text_frame
    sub_tf.word_wrap = True
    sp = sub_tf.paragraphs[0]
    sp.text = (guide.get("explanation") or {}).get("simple_summary") or job.get("summary") or ""
    sp.font.size = Pt(18)
    sp.font.color.rgb = text_muted

    # Content Slides
    for spec in slides_spec[1:] if len(slides_spec) > 1 else slides_spec:
        slide = prs.slides.add_slide(blank_layout)
        _style_bg(slide)

        header_box = slide.shapes.add_textbox(Inches(0.8), Inches(0.6), Inches(11.7), Inches(1.1))
        htf = header_box.text_frame
        htf.word_wrap = True
        hp = htf.paragraphs[0]
        hp.text = str(spec.get("title") or "Topic Breakdown")
        hp.font.size = Pt(28)
        hp.font.bold = True
        hp.font.color.rgb = accent_purple

        if spec.get("subtitle"):
            subp = htf.add_paragraph()
            subp.text = str(spec["subtitle"])
            subp.font.size = Pt(14)
            subp.font.color.rgb = accent_green

        spec_ch_id = spec.get("chapter_id")
        ch_match = chapters_by_id.get(spec_ch_id) if spec_ch_id else None
        thumb_file = resolve_thumbnail_path(job_id, ch_match.get("thumbnail_path")) if ch_match else None

        body_width = Inches(7.4) if thumb_file is not None else Inches(11.5)
        body_box = slide.shapes.add_textbox(Inches(0.9), Inches(1.9), body_width, Inches(4.9))
        btf = body_box.text_frame
        btf.word_wrap = True
        bullets = spec.get("bullets") or []
        for b_idx, bullet in enumerate(bullets[:6]):
            p = btf.paragraphs[0] if b_idx == 0 else btf.add_paragraph()
            p.text = f"- {bullet}"
            p.font.size = Pt(18)
            p.font.color.rgb = text_light
            p.space_after = Pt(12)

        if thumb_file is not None:
            slide.shapes.add_picture(str(thumb_file), Inches(8.6), Inches(2.0), width=Inches(3.8))

        if spec.get("speaker_notes"):
            notes_slide = slide.notes_slide
            notes_slide.notes_text_frame.text = str(spec["speaker_notes"])

    buf = io.BytesIO()
    prs.save(buf)
    buf.seek(0)
    return buf.getvalue()


def _to_docx_bytes(job: dict) -> bytes:
    """Build a formatted Word (.docx) study guide & report document."""
    from docx import Document
    from docx.shared import Inches, Pt

    guide = job.get("study_guide") or generate_study_guide(job)
    explanation = guide.get("explanation") or {}
    notes = guide.get("study_notes") or {}
    cue_cards = guide.get("cue_cards") or []
    mcqs = guide.get("mcq_questions") or []
    qa_pairs = guide.get("qa_pairs") or []
    chapters = job.get("chapters") or []
    chapters_by_id = {ch.get("chapter_id"): ch for ch in chapters if ch.get("chapter_id")}
    job_id = job.get("job_id") or ""
    transcript = job.get("transcript") or []

    title = job.get("title") or (job.get("filename") or "EchoTag Study Report").rsplit(".", 1)[0]
    upload_time = job.get("upload_time")
    date_str = upload_time.strftime("%B %d, %Y") if hasattr(upload_time, "strftime") else "Recent"

    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Calibri"
    style.font.size = Pt(11)

    doc.add_heading(title, level=0)
    doc.add_paragraph(
        f"EchoTag Study Report & Executive Guide | Date: {date_str} | "
        f"Language: {(job.get('language') or 'en').upper()} | Chapters: {len(chapters)}"
    )

    doc.add_heading("1. Easy Explanation & Core Takeaways", level=1)
    if explanation.get("simple_summary"):
        doc.add_paragraph(explanation["simple_summary"])
    for takeaway in explanation.get("key_takeaways") or []:
        doc.add_paragraph(str(takeaway), style="List Bullet")

    doc.add_heading("2. Structured Study Notes", level=1)
    if notes.get("overview"):
        doc.add_paragraph(notes["overview"])
    for sec in notes.get("sections") or []:
        heading = sec.get("heading") or "Section Notes"
        tr = f" ({sec['time_range']})" if sec.get("time_range") else ""
        doc.add_heading(f"{heading}{tr}", level=2)
        sec_ch = chapters_by_id.get(sec.get("chapter_id")) if sec.get("chapter_id") else None
        thumb_file = resolve_thumbnail_path(job_id, sec_ch.get("thumbnail_path")) if sec_ch else None
        if thumb_file is not None:
            doc.add_picture(str(thumb_file), width=Inches(3.2))
        for bullet in sec.get("bullets") or []:
            doc.add_paragraph(str(bullet), style="List Bullet")

    if notes.get("key_terms"):
        doc.add_heading("Key Terms & Definitions", level=2)
        for kt in notes["key_terms"]:
            p = doc.add_paragraph()
            run_term = p.add_run(f"{kt.get('term', '')}: ")
            run_term.bold = True
            p.add_run(str(kt.get("definition", "")))

    if cue_cards:
        doc.add_heading("3. Practice Cue Cards (Flashcards)", level=1)
        for idx, card in enumerate(cue_cards, 1):
            p = doc.add_paragraph()
            r1 = p.add_run(f"Card {idx} Prompt: ")
            r1.bold = True
            p.add_run(str(card.get("front", "")))
            p_ans = doc.add_paragraph()
            r2 = p_ans.add_run("Answer: ")
            r2.bold = True
            p_ans.add_run(str(card.get("back", "")))

    if mcqs:
        doc.add_heading("4. Self-Test Multiple Choice Questions", level=1)
        letters = ["A", "B", "C", "D"]
        for idx, q in enumerate(mcqs, 1):
            qp = doc.add_paragraph()
            qr = qp.add_run(f"Q{idx}. {q.get('question', '')}")
            qr.bold = True
            for o_idx, opt in enumerate(q.get("options") or []):
                letter = letters[o_idx] if o_idx < len(letters) else str(o_idx + 1)
                doc.add_paragraph(f"    {letter}. {opt}")
            corr_idx = int(q.get("correct_index") or 0)
            corr_letter = letters[corr_idx] if corr_idx < len(letters) else str(corr_idx + 1)
            ans_p = doc.add_paragraph(f"Answer: {corr_letter} — {q.get('explanation', '')}")
            ans_p.runs[0].italic = True

    if qa_pairs:
        doc.add_heading("5. Study Q&A Bank", level=1)
        for idx, qa in enumerate(qa_pairs, 1):
            qp = doc.add_paragraph()
            qr = qp.add_run(f"Q{idx}: {qa.get('question', '')}")
            qr.bold = True
            doc.add_paragraph(f"Answer: {qa.get('answer', '')}")

    doc.add_heading("6. Complete Timestamped Transcript", level=1)
    for seg in transcript:
        m = int(seg.get("start", 0) // 60)
        s = int(seg.get("start", 0) % 60)
        spk = seg.get("speaker") or "Speaker"
        p = doc.add_paragraph()
        r = p.add_run(f"[{m:02d}:{s:02d}] {spk}: ")
        r.bold = True
        p.add_run(str(seg.get("text", "")))

    buf = io.BytesIO()
    doc.save(buf)
    buf.seek(0)
    return buf.getvalue()


@router.get("/{job_id}/pptx")
async def export_pptx(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download an AI-generated PowerPoint (.pptx) presentation deck."""
    job, r_count = _apply_redaction(raw_job, redact)
    data = _to_pptx_bytes(job)
    base = (job.get("title") or job.get("filename") or "presentation").rsplit(".", 1)[0]
    safe_name = "".join(c if c.isalnum() or c in ("-", "_", " ") else "_" for c in base).strip() or "presentation"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        headers=_redaction_headers({"Content-Disposition": _attachment(f"{safe_name}.pptx")}, r_count, redact),
    )


@router.get("/{job_id}/cards")
async def export_cue_cards(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download the cue cards as tab-separated text, ready to import into Anki or Quizlet."""
    job, r_count = _apply_redaction(raw_job, redact)
    return PlainTextResponse(
        content=_to_cards_txt(job),
        media_type="text/plain; charset=utf-8",
        headers=_redaction_headers(
            {"Content-Disposition": _attachment(f"{_safe_file_stem(job, 'cue_cards')}_cards.txt")}, r_count, redact
        ),
    )


@router.get("/{job_id}/docx")
async def export_docx(
    redact: bool = Query(False),
    raw_job: dict = Depends(_authorized_export_job_dep),  # noqa: B008
):
    """Download an AI-generated Microsoft Word (.docx) study notes & report document."""
    job, r_count = _apply_redaction(raw_job, redact)
    data = _to_docx_bytes(job)
    safe_name = _safe_file_stem(job, "study_report")
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers=_redaction_headers({"Content-Disposition": _attachment(f"{safe_name}_report.docx")}, r_count, redact),
    )


def _get_or_build_lens_items(job: dict, lens_name: str) -> dict:
    existing = ((job.get("lens_outputs") or {}).get(lens_name) or {}).get("items")
    if isinstance(existing, dict) and existing:
        return existing
    env = generate_lens_output(job, lens_name)
    return env.get("items") or {}


def _to_meeting_markdown(job: dict) -> str:
    """Format Meeting lens output (decisions, action items, follow-ups, minutes) as Markdown."""
    items = _get_or_build_lens_items(job, "meeting")
    title = job.get("title") or (job.get("filename") or "Meeting Recording").rsplit(".", 1)[0]
    minutes = items.get("minutes") or items.get("meeting_minutes") or {}
    summary = (
        (minutes.get("executive_summary") if isinstance(minutes, dict) else None)
        or items.get("summary")
        or job.get("summary")
        or "Meeting minutes summary."
    )
    decisions = items.get("decisions") or []
    action_items = items.get("action_items") or job.get("action_items") or []
    follow_ups = items.get("follow_ups") or []

    lines = [f"# Meeting Minutes: {title}", "", "## Executive Summary", summary, ""]

    lines.append("## Decisions")
    if decisions:
        for dec in decisions:
            text = dec.get("decision") or dec.get("text") or str(dec)
            ts = dec.get("time_formatted") or ""
            prefix = f"[{ts}] " if ts else ""
            lines.append(f"- {prefix}{text}")
    else:
        lines.append("- No explicit decisions captured.")
    lines.append("")

    lines.append("## Action Items")
    if action_items:
        for act in action_items:
            task = act.get("task") or act.get("text") or str(act)
            owner = act.get("owner") or "Team"
            due = act.get("due_date")
            done = act.get("completed") or act.get("done")
            mark = "x" if done else " "
            due_part = f" | Due: {due}" if due else ""
            lines.append(f"- [{mark}] **{owner}**: {task}{due_part}")
    else:
        lines.append("- No action items captured.")
    lines.append("")

    if follow_ups:
        lines.append("## Follow-Ups")
        for fu in follow_ups:
            text = fu.get("topic") or fu.get("text") or str(fu)
            lines.append(f"- {text}")
        lines.append("")

    chapters = job.get("chapters") or []
    if chapters:
        lines.append("## Discussion Topics")
        for i, ch in enumerate(chapters, 1):
            lines.append(f"### {i}. {ch.get('title', f'Topic {i}')}")
            if ch.get("summary"):
                lines.append(ch["summary"])
            lines.append("")

    return "\n".join(lines)


def _to_meeting_docx_bytes(job: dict) -> bytes:
    """Build a formatted Word (.docx) meeting minutes document."""
    from docx import Document
    from docx.shared import Pt

    items = _get_or_build_lens_items(job, "meeting")
    title = job.get("title") or (job.get("filename") or "Meeting Minutes").rsplit(".", 1)[0]
    minutes = items.get("minutes") or items.get("meeting_minutes") or {}
    summary = (
        (minutes.get("executive_summary") if isinstance(minutes, dict) else None)
        or items.get("summary")
        or job.get("summary")
        or "Meeting minutes summary."
    )
    decisions = items.get("decisions") or []
    action_items = items.get("action_items") or job.get("action_items") or []
    follow_ups = items.get("follow_ups") or []
    chapters = job.get("chapters") or []

    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Calibri"
    style.font.size = Pt(11)

    doc.add_heading(f"Meeting Minutes: {title}", level=0)
    doc.add_heading("Executive Summary", level=1)
    doc.add_paragraph(summary)

    doc.add_heading("Decisions", level=1)
    if decisions:
        for dec in decisions:
            text = dec.get("decision") or dec.get("text") or str(dec)
            ts = dec.get("time_formatted") or ""
            doc.add_paragraph(f"[{ts}] {text}" if ts else text, style="List Bullet")
    else:
        doc.add_paragraph("No explicit decisions captured.")

    doc.add_heading("Action Items", level=1)
    if action_items:
        for act in action_items:
            task = act.get("task") or act.get("text") or str(act)
            owner = act.get("owner") or "Team"
            due = act.get("due_date")
            status_lbl = "Done" if (act.get("completed") or act.get("done")) else "Open"
            due_str = f" (Due: {due})" if due else ""
            p = doc.add_paragraph(style="List Bullet")
            r = p.add_run(f"[{status_lbl}] {owner}: ")
            r.bold = True
            p.add_run(f"{task}{due_str}")
    else:
        doc.add_paragraph("No action items captured.")

    if follow_ups:
        doc.add_heading("Follow-Ups", level=1)
        for fu in follow_ups:
            doc.add_paragraph(fu.get("topic") or fu.get("text") or str(fu), style="List Bullet")

    if chapters:
        doc.add_heading("Agenda & Chapter Summary", level=1)
        for i, ch in enumerate(chapters, 1):
            doc.add_heading(f"{i}. {ch.get('title', f'Topic {i}')}", level=2)
            if ch.get("summary"):
                doc.add_paragraph(str(ch["summary"]))

    buf = io.BytesIO()
    doc.save(buf)
    buf.seek(0)
    return buf.getvalue()


def _to_podcast_markdown(job: dict) -> str:
    """Format Podcast lens output (show notes, YouTube chapter list, quotable moments) as Markdown."""
    items = _get_or_build_lens_items(job, "podcast")
    title = job.get("title") or (job.get("filename") or "Podcast Episode").rsplit(".", 1)[0]
    show_notes = items.get("show_notes") or {}
    summary = (
        (show_notes.get("summary") if isinstance(show_notes, dict) else None)
        or (show_notes if isinstance(show_notes, str) else None)
        or job.get("summary")
        or "Episode show notes."
    )
    chapter_list = items.get("chapter_list") or []
    quotes = items.get("quotable_moments") or []

    lines = [f"# Show Notes: {title}", "", "## Episode Overview", summary, ""]

    if isinstance(show_notes, dict) and show_notes.get("highlights"):
        lines.append("## Episode Highlights")
        for hl in show_notes["highlights"]:
            lines.append(f"- {hl}")
        lines.append("")

    if chapter_list:
        lines.append("## Chapters")
        for line in chapter_list:
            lines.append(f"- {line}")
        lines.append("")

    if quotes:
        lines.append("## Quotable Moments")
        for q in quotes:
            q_text = q.get("quote") or q.get("text") or str(q)
            spk = q.get("speaker") or "Speaker"
            ts = q.get("time_formatted") or ""
            prefix = f"[{ts}] " if ts else ""
            lines.append(f"> \"{q_text}\" — {spk} {prefix}".strip())
            lines.append("")

    return "\n".join(lines)


def _to_podcast_chapters_txt(job: dict) -> str:
    """Return YouTube-style plain chapter list formatted '00:00 Title' per line."""
    items = _get_or_build_lens_items(job, "podcast")
    chapter_list = items.get("chapter_list") or []
    if chapter_list:
        return "\n".join(str(line) for line in chapter_list) + "\n"
    chapters = job.get("chapters") or []
    lines = []
    for idx, ch in enumerate(chapters, 1):
        start = float(ch.get("start") or 0.0)
        m = int(start // 60)
        s = int(start % 60)
        lines.append(f"{m:02d}:{s:02d} {ch.get('title') or f'Chapter {idx}'}")
    return "\n".join(lines) + "\n"


@router.get("/{job_id}/meeting/md")
async def export_meeting_markdown(
    job_id: str,
    redact: bool = Query(False),
    token: str | None = Query(None),
    share_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
):
    """Download Meeting lens minutes as Markdown (owner or valid share_token)."""
    raw_job = await _get_authorized_export_job(
        job_id, token=token, share_token=share_token, credentials=credentials, x_api_key=x_api_key
    )
    job, r_count = _apply_redaction(raw_job, redact)
    safe_name = _safe_file_stem(job, "meeting_minutes")
    return PlainTextResponse(
        content=_to_meeting_markdown(job),
        media_type="text/markdown; charset=utf-8",
        headers=_redaction_headers(
            {"Content-Disposition": _attachment(f"{safe_name}_minutes.md")}, r_count, redact
        ),
    )


@router.get("/{job_id}/meeting/docx")
async def export_meeting_docx(
    job_id: str,
    redact: bool = Query(False),
    token: str | None = Query(None),
    share_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
):
    """Download Meeting lens minutes as formatted Word (.docx)."""
    raw_job = await _get_authorized_export_job(
        job_id, token=token, share_token=share_token, credentials=credentials, x_api_key=x_api_key
    )
    job, r_count = _apply_redaction(raw_job, redact)
    safe_name = _safe_file_stem(job, "meeting_minutes")
    return Response(
        content=_to_meeting_docx_bytes(job),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers=_redaction_headers(
            {"Content-Disposition": _attachment(f"{safe_name}_minutes.docx")}, r_count, redact
        ),
    )


@router.get("/{job_id}/podcast/md")
async def export_podcast_markdown(
    job_id: str,
    redact: bool = Query(False),
    token: str | None = Query(None),
    share_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
):
    """Download Podcast lens show notes as Markdown."""
    raw_job = await _get_authorized_export_job(
        job_id, token=token, share_token=share_token, credentials=credentials, x_api_key=x_api_key
    )
    job, r_count = _apply_redaction(raw_job, redact)
    safe_name = _safe_file_stem(job, "podcast_show_notes")
    return PlainTextResponse(
        content=_to_podcast_markdown(job),
        media_type="text/markdown; charset=utf-8",
        headers=_redaction_headers(
            {"Content-Disposition": _attachment(f"{safe_name}_shownotes.md")}, r_count, redact
        ),
    )


@router.get("/{job_id}/podcast/chapters")
async def export_podcast_chapters(
    job_id: str,
    redact: bool = Query(False),
    token: str | None = Query(None),
    share_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
):
    """Download Podcast plain chapter list formatted '00:00 Title'."""
    raw_job = await _get_authorized_export_job(
        job_id, token=token, share_token=share_token, credentials=credentials, x_api_key=x_api_key
    )
    job, r_count = _apply_redaction(raw_job, redact)
    safe_name = _safe_file_stem(job, "chapters")
    return PlainTextResponse(
        content=_to_podcast_chapters_txt(job),
        media_type="text/plain; charset=utf-8",
        headers=_redaction_headers(
            {"Content-Disposition": _attachment(f"{safe_name}_chapters.txt")}, r_count, redact
        ),
    )
