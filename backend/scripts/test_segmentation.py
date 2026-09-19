#!/usr/bin/env python3
"""
EchoTag — Standalone segmentation test script.

Usage:
  python scripts/test_segmentation.py --transcript path/to/transcript.json

The transcript JSON should be a list of {start, end, text} objects,
which is what sentence_splitter.py produces and what gets stored in MongoDB.

You can generate a sample transcript by running the API and fetching:
  GET /api/v1/results/{job_id}  →  .transcript field

This script lets you tune SIMILARITY_PERCENTILE and SENTENCE_WINDOW in your
.env and see their effect on chapter boundaries without running the full pipeline.
"""
import argparse
import json
import sys
from pathlib import Path

# Add the backend directory to sys.path so imports resolve correctly.
sys.path.insert(0, str(Path(__file__).parent.parent))

from pipeline.segmentation import segment
from app.core.config import settings


def main():
    parser = argparse.ArgumentParser(description="Test chapter segmentation on a transcript.")
    parser.add_argument(
        "--transcript",
        required=True,
        help="Path to a JSON file containing a list of {start, end, text} objects.",
    )
    args = parser.parse_args()

    transcript_path = Path(args.transcript)
    if not transcript_path.exists():
        print(f"Error: file not found: {transcript_path}")
        sys.exit(1)

    with open(transcript_path, "r", encoding="utf-8") as f:
        sentences = json.load(f)

    print(f"\n{'='*60}")
    print(f"Loaded {len(sentences)} sentences from {transcript_path.name}")
    print(f"Config: SIMILARITY_PERCENTILE={settings.SIMILARITY_PERCENTILE}, "
          f"SENTENCE_WINDOW={settings.SENTENCE_WINDOW}, "
          f"MIN_CHAPTER_DURATION={settings.MIN_CHAPTER_DURATION}s")
    print(f"{'='*60}\n")

    chapters = segment(sentences)

    total_duration = sentences[-1]["end"] if sentences else 0
    print(f"\n{'='*60}")
    print(f"Detected {len(chapters)} chapters (total: {total_duration:.1f}s)")
    print(f"{'='*60}")
    for i, ch in enumerate(chapters, 1):
        duration = ch["end"] - ch["start"]
        n_sents = len(ch["sentence_indices"])
        preview = ch.get("text", "")[:80].replace("\n", " ")
        print(f"\nChapter {i:02d} | {ch['start']:.1f}s – {ch['end']:.1f}s "
              f"({duration:.1f}s, {n_sents} sentences)")
        print(f"  Preview: {preview}…")


if __name__ == "__main__":
    main()
