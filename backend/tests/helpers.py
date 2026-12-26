"""Shared by the tests of features that need several signed-in people."""
import asyncio
import uuid

from app.core.security import create_access_token, hash_password
from app.models.job import create_job, update_job_status, update_job_transcript
from app.models.user import create_user

_HASH = hash_password("Pass1234!Pass")


def run_async(coro):
    return asyncio.run(coro)


class Person:
    def __init__(self, name: str) -> None:
        self.email = f"{name.lower()}_{uuid.uuid4().hex[:8]}@example.com"
        self.id = run_async(create_user(email=self.email, password_hash=_HASH, name=name))["user_id"]
        token = create_access_token({"sub": self.id, "email": self.email})
        self.headers = {"Authorization": f"Bearer {token}"}


def sentences(*texts: str, speaker: str = "Speaker 1", length: float = 5.0) -> list[dict]:
    return [
        {"start": i * length, "end": (i + 1) * length, "text": text, "speaker": speaker}
        for i, text in enumerate(texts)
    ]


def make_recording(owner: Person, title: str, transcript: list[dict]) -> str:
    async def _create() -> str:
        job_id = await create_job("audio.wav", "original.wav", user_id=owner.id, title=title)
        await update_job_transcript(job_id, transcript)
        await update_job_status(job_id, "done")
        return job_id

    return run_async(_create())
