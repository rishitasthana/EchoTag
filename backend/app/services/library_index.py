"""
EchoTag — Stored passages for questions across the library.

MongoDB collection: passages, one document per passage with its vector as raw float32 bytes.

Each build of a recording's passages has its own id, and the job document says which build is current
(`rag_index`). A new build is written first and switched to afterwards, so a question asked in between
still sees a complete set. Editing the transcript removes `rag_index`, and the next question rebuilds it.
"""
from __future__ import annotations

import asyncio
import uuid
from typing import Any

import numpy as np
from app.core.database import get_database

COLLECTION = "passages"
# Vectors are compared in memory. That is quick up to roughly 100,000 passages (about 1,000 hours of speech);
# a larger library would need a vector database.
MAX_RECORDINGS = 1000


async def ensure_passage_indexes() -> None:
    await get_database()[COLLECTION].create_index([("job_id", 1), ("build", 1), ("position", 1)])


async def delete_passages(job_id: str) -> None:
    await get_database()[COLLECTION].delete_many({"job_id": job_id})


async def index_recording(job_id: str) -> str | None:
    """Build and store the passages of one recording. Returns the build id, or None if it changed meanwhile."""
    from pipeline.library_rag import INDEX_VERSION, build_passages, embed_texts

    db = get_database()
    job = await db["jobs"].find_one({"job_id": job_id}, {"_id": 0, "transcript": 1, "rag_rev": 1})
    if not job:
        return None
    passages = build_passages(job.get("transcript") or [])
    vectors = await asyncio.to_thread(embed_texts, [p["text"] for p in passages])
    build = uuid.uuid4().hex
    if passages:
        await db[COLLECTION].insert_many([
            {"job_id": job_id, "build": build, "position": i, "vector": vectors[i].tobytes(), **p}
            for i, p in enumerate(passages)
        ])
    # rag_rev goes up with every transcript edit, so this fails if the text changed since it was read.
    switched = await db["jobs"].update_one(
        {"job_id": job_id, "rag_rev": job.get("rag_rev")},
        {"$set": {"rag_index": {"version": INDEX_VERSION, "build": build}}},
    )
    if not switched.matched_count:
        await db[COLLECTION].delete_many({"job_id": job_id, "build": build})
        return None
    await db[COLLECTION].delete_many({"job_id": job_id, "build": {"$ne": build}})
    return build


async def ask_library(question: str, jobs_query: dict[str, Any]) -> dict[str, Any]:
    """Answer a question from the finished recordings that match `jobs_query`, which decides who may see what."""
    from pipeline.library_rag import INDEX_VERSION, answer_question

    db = get_database()
    jobs = await db["jobs"].find(
        {"$and": [jobs_query, {"status": "done"}]},
        {"_id": 0, "job_id": 1, "title": 1, "filename": 1, "rag_index": 1},
    ).sort("upload_time", -1).to_list(length=MAX_RECORDINGS)

    builds: list[str] = []
    titles: dict[str, str] = {}
    for job in jobs:
        titles[job["job_id"]] = job.get("title") or (job.get("filename") or "Recording").rsplit(".", 1)[0]
        current = job.get("rag_index") or {}
        build = current.get("build") if current.get("version") == INDEX_VERSION else await index_recording(job["job_id"])
        if build:
            builds.append(build)

    rows = await db[COLLECTION].find(
        {"job_id": {"$in": list(titles)}, "build": {"$in": builds}},
        {"job_id": 1, "text": 1, "vector": 1, "start": 1},
    ).to_list(length=None)
    for row in rows:
        row["recording_title"] = titles[row["job_id"]]
        row["search_text"] = titles[row["job_id"]]
    vectors = (
        np.frombuffer(b"".join(row.pop("vector") for row in rows), dtype=np.float32).reshape(len(rows), -1)
        if rows
        else np.empty((0, 384), dtype=np.float32)
    )

    loop = asyncio.get_running_loop()

    async def _details(chosen: list[dict[str, Any]]) -> list[dict[str, Any]]:
        found = await db[COLLECTION].find(
            {"_id": {"$in": [p["_id"] for p in chosen]}}, {"sentences": 1}
        ).to_list(length=None)
        sentences = {row["_id"]: row["sentences"] for row in found}
        chapter_rows = await db["jobs"].find(
            {"job_id": {"$in": list({p["job_id"] for p in chosen})}},
            {"_id": 0, "job_id": 1, "chapters.title": 1, "chapters.start": 1},
        ).to_list(length=None)
        chapters = {row["job_id"]: row.get("chapters") or [] for row in chapter_rows}
        return [
            {
                **p,
                # Passages vanish between the two reads only if the recording was just edited or deleted.
                "sentences": sentences.get(p["_id"])
                or [{"start": p["start"], "end": p["start"], "speaker": "", "text": p["text"]}],
                "chapter_title": next(
                    (c.get("title") for c in reversed(chapters.get(p["job_id"], []))
                     if float(c.get("start") or 0.0) <= p["start"] + 0.5),
                    None,
                ),
            }
            for p in chosen
        ]

    return await asyncio.to_thread(
        answer_question,
        question,
        rows,
        vectors,
        len(jobs),
        lambda chosen: asyncio.run_coroutine_threadsafe(_details(chosen), loop).result(timeout=30),
    )
