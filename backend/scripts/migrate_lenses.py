"""
EchoTag — Non-destructive migration script for Phase 1 Lens data model.

Upgrades existing job documents:
  - Moves legacy `study_guide` into `lens_outputs.study` (preserving `study_guide`)
  - Ensures `lens` defaults to `"overview"` if missing
  - Populates `suggested_lens` using content-type heuristic if missing
  - Adds deterministic `chapter_id` (`ch-0`, `ch-1`, ...) on chapters if missing

Usage:
  python backend/scripts/migrate_lenses.py
"""
from __future__ import annotations

import asyncio
import sys
from datetime import UTC, datetime
from pathlib import Path

_backend_root = Path(__file__).resolve().parents[1]
if str(_backend_root) not in sys.path:
    sys.path.insert(0, str(_backend_root))

from app.core.database import close_database, get_database
from pipeline.lens_common import ensure_chapter_ids
from pipeline.lens_heuristic import build_overview_lens, infer_suggested_lens


async def migrate_lenses(db=None) -> int:
    """
    Non-destructively migrate jobs to the Phase 1 lens schema.
    Returns count of modified job documents.
    """
    owns_conn = db is None
    if db is None:
        db = get_database()

    cursor = db["jobs"].find({})
    jobs = await cursor.to_list(length=5000)
    modified = 0

    for job in jobs:
        updates: dict = {}
        chapters = job.get("chapters") or []
        norm_chapters = ensure_chapter_ids(chapters)
        if norm_chapters != chapters:
            updates["chapters"] = norm_chapters

        if not job.get("lens"):
            updates["lens"] = "overview"

        if not job.get("suggested_lens"):
            transcript = job.get("transcript") or []
            dur = float(job.get("duration") or (transcript[-1].get("end", 0.0) if transcript else 0.0))
            updates["suggested_lens"] = infer_suggested_lens(transcript, norm_chapters, duration=dur)

        lens_outputs = dict(job.get("lens_outputs") or {})
        changed_outputs = False

        if "overview" not in lens_outputs and job.get("status") == "done":
            lens_outputs["overview"] = build_overview_lens({**job, "chapters": norm_chapters})
            changed_outputs = True

        legacy_guide = job.get("study_guide")
        if isinstance(legacy_guide, dict) and legacy_guide and "study" not in lens_outputs:
            engine = legacy_guide.get("engine") or "local"
            if engine == "local-nlp":
                engine = "local"
            lens_outputs["study"] = {
                "generated_by": engine,
                "generated_at": datetime.now(UTC).isoformat(),
                "stale": False,
                "items": legacy_guide,
            }
            changed_outputs = True

        if changed_outputs:
            updates["lens_outputs"] = lens_outputs

        if updates:
            await db["jobs"].update_one({"_id": job["_id"]}, {"$set": updates})
            modified += 1

    if owns_conn:
        await close_database()
    return modified


if __name__ == "__main__":
    count = asyncio.run(migrate_lenses())
    print(f"[migrate_lenses] Migrated {count} job document(s).")
