"""Questions across the whole library: passages, ranking, citations and who may see what."""
import itertools

import numpy as np
import pytest
from app.core.database import get_database
from app.main import app
from app.services.library_index import index_recording
from fastapi.testclient import TestClient
from pipeline import library_rag as rag

from tests.helpers import Person, make_recording, run_async, sentences

client = TestClient(app)

BUDGET = sentences(
    "Welcome everyone to the quarterly review.",
    "The marketing budget was cut by twenty percent in March.",
    "We will hire two engineers instead.",
)
GARDEN = sentences(
    "Tomatoes need at least six hours of direct sunlight every day.",
    "Water them early in the morning so the leaves can dry.",
)


def ask(person: Person, question: str, **body):
    return client.post("/api/v1/ask", json={"question": question, **body}, headers=person.headers)


def test_passages_overlap_and_cover_every_sentence():
    transcript = sentences(*[f"Sentence number {i} has exactly seven words." for i in range(60)])
    passages = rag.build_passages(transcript)
    assert len(passages) > 1
    covered = {s["start"] for p in passages for s in p["sentences"]}
    assert covered == {s["start"] for s in transcript}
    for before, after in itertools.pairwise(passages):
        assert after["sentences"][0] == before["sentences"][-1]
    assert rag.build_passages([]) == []
    assert len(rag.build_passages(sentences("word " * 500, "short one"))) == 2


def test_exact_words_are_found_even_when_the_meaning_vector_misses():
    passages = [
        {"job_id": "a", "text": "Ticket ZX81 was closed."},
        {"job_id": "b", "text": "The weather was lovely."},
    ]
    vectors = np.array([[0.0, 1.0], [0.1, 0.9]], dtype=np.float32)
    ranked = rag.rank_passages("ZX81", np.array([1.0, 0.0], dtype=np.float32), passages, vectors)
    assert [i for i, _ in ranked] == [0]


def test_one_recording_cannot_fill_every_source():
    passages = [{"job_id": "long", "text": "budget"}] * 20 + [{"job_id": "short", "text": "budget"}]
    vectors = np.ones((21, 1), dtype=np.float32)
    vectors[-1] = 0.5
    ranked = rag.rank_passages("budget", np.ones(1, dtype=np.float32), passages, vectors)
    jobs = [passages[i]["job_id"] for i, _ in ranked]
    assert jobs.count("long") == rag.MAX_PER_RECORDING
    assert "short" in jobs


@pytest.mark.parametrize(
    ("reply", "answer", "sources"),
    [
        ("Cut in March [2]. Hiring follows [1, 2].", "Cut in March [1]. Hiring follows [2][1].", ["b", "a"]),
        ("Made up [9].", "Made up.", []),
        ("No source at all.", "No source at all.", []),
    ],
)
def test_only_citations_that_exist_survive(reply, answer, sources):
    assert rag._keep_cited(reply, ["a", "b"]) == (answer, sources)


def test_llm_answer_is_used_only_with_valid_citations():
    passages = [{"job_id": "j", "recording_title": "Review", **p} for p in rag.build_passages(BUDGET)]
    vectors = rag.embed_texts([p["text"] for p in passages])
    prompts = []

    def llm(text):
        def reply(prompt, **_):
            prompts.append(prompt)
            return text
        return reply

    question = "What happened to the marketing budget?"
    good = rag.answer_question(question, passages, vectors, 1, llm=llm("It was cut [1]."))
    assert good["answer"] == "It was cut [1]."
    assert good["citations"][0]["start"] == 5.0
    assert "<untrusted_data" in prompts[0]

    unsupported = rag.answer_question(question, passages, vectors, 1, llm=llm("Trust me."))
    assert "Trust me" not in unsupported["answer"]
    assert unsupported["citations"]

    missing = rag.answer_question(question, passages, vectors, 1, llm=llm("NOT_FOUND"))
    assert missing["citations"] == []


def test_ask_links_to_the_exact_moment_and_never_crosses_accounts():
    me, stranger = Person("Me"), Person("Stranger")
    budget = make_recording(me, "Quarterly review", BUDGET)
    make_recording(me, "Garden show", GARDEN)

    assert client.post("/api/v1/ask", json={"question": "budget?"}).status_code == 401
    answer = ask(me, "What happened to the marketing budget?").json()
    assert answer["recordings_searched"] == 2
    top = answer["citations"][0]
    assert (top["job_id"], top["start"], top["number"]) == (budget, 5.0, 1)

    assert ask(me, "How do volcanoes erupt?").json()["citations"] == []
    empty = ask(stranger, "What happened to the marketing budget?").json()
    assert empty["citations"] == []
    assert empty["recordings_searched"] == 0


def test_editing_or_deleting_a_recording_updates_the_answers():
    me = Person("Editor")
    job_id = make_recording(me, "Review", BUDGET)
    assert ask(me, "What happened to the marketing budget?").json()["citations"]

    changed = [{**BUDGET[0], "text": "Penguins huddle together to stay warm in winter."}]
    assert client.put(f"/api/v1/jobs/{job_id}/transcript", json={"transcript": changed}, headers=me.headers).is_success
    assert ask(me, "What happened to the marketing budget?").json()["citations"] == []
    assert ask(me, "How do penguins stay warm?").json()["citations"]

    client.delete(f"/api/v1/jobs/{job_id}", headers=me.headers)
    assert run_async(_count(job_id)) == 0


async def _count(job_id: str) -> int:
    return await get_database()["passages"].count_documents({"job_id": job_id})


def test_passages_of_an_outdated_transcript_are_not_kept(monkeypatch):
    me = Person("Racer")
    job_id = make_recording(me, "Review", BUDGET)
    embed = rag.embed_texts

    def edit_while_embedding(texts):
        # As if someone saved a correction while the passages were being built.
        from app.core.config import settings
        from pymongo import MongoClient

        with MongoClient(settings.MONGO_URI) as mongo:
            mongo[settings.MONGO_DB_NAME]["jobs"].update_one({"job_id": job_id}, {"$inc": {"rag_rev": 1}})
        return embed(texts)

    monkeypatch.setattr(rag, "embed_texts", edit_while_embedding)
    assert run_async(index_recording(job_id)) is None
    assert run_async(_count(job_id)) == 0
