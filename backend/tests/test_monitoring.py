"""Monitoring dashboard: stage timing, whose figures are shown, and interrupted runs."""
import time
from datetime import UTC, datetime, timedelta

from app.api.v1.monitoring import _daily
from app.core.request_metrics import percentile
from app.main import app
from app.models.job_run import RunTimer, fail_interrupted_runs, finish_run, insert_run
from fastapi.testclient import TestClient
from scripts.set_admin import set_admin

from tests.helpers import Person, make_recording, run_async, sentences

client = TestClient(app)


def dashboard(person: Person, **params):
    return client.get("/api/v1/monitoring", params=params, headers=person.headers)


def add_run(person: Person, job_id: str, error: str | None = None, seconds: float = 10.0) -> None:
    run = RunTimer({"job_id": job_id, "user_id": person.id})
    run.stage("transcription")
    run.audio_seconds = 40.0
    result = {**run.finished(error), "seconds": seconds, "stages": {"transcription": 8.0, "summarization": 2.0}}

    async def _save():
        await insert_run(run.started())
        await finish_run(run.run_id, result)

    run_async(_save())


def test_run_timer_adds_up_stages_and_names_the_one_that_failed():
    run = RunTimer({"job_id": "j"})
    run.stage("transcription")
    time.sleep(0.05)
    run.stage("summarization")
    result = run.finished("ValueError: no")
    assert result["failed_stage"] == "summarization"
    assert result["stages"]["transcription"] >= 0.04
    assert set(result["stages"]) == {"transcription", "summarization"}
    assert result["status"] == "failed"


def test_percentile():
    assert percentile([], 0.5) is None
    assert percentile([3, 1, 2], 0.5) == 2
    assert percentile(list(range(1, 101)), 0.95) == 95
    assert percentile([7], 0.95) == 7


def test_days_follow_the_viewers_time_zone():
    late = datetime.now(UTC).replace(hour=23, minute=0) - timedelta(days=1)
    runs = [{"started_at": late, "status": "done"}]
    in_utc = {d.date: d.done for d in _daily(runs, 3, timedelta(0))}
    in_india = {d.date: d.done for d in _daily(runs, 3, timedelta(minutes=330))}
    assert in_utc[late.date().isoformat()] == 1
    assert in_india[(late.date() + timedelta(days=1)).isoformat()] == 1


def test_people_see_their_own_figures_and_administrators_see_the_server():
    me, other = Person("Mona"), Person("Omar")
    mine = make_recording(me, "My call", sentences("Hello there."))
    add_run(me, mine)
    add_run(me, mine, error="ValueError: broken file")
    add_run(other, make_recording(other, "Secret title", sentences("Hi.")), error="ValueError: secret detail")

    assert client.get("/api/v1/monitoring").status_code == 401
    view = dashboard(me).json()
    totals = view["totals"]
    assert (totals["done"], totals["failed"], totals["success_rate"], totals["speed"]) == (1, 1, 0.5, 4.0)
    assert {s["stage"]: s["share"] for s in view["stages"]} == {"transcription": 0.8, "summarization": 0.2}
    assert [(f["title"], f["stage"], f["error"]) for f in view["failures"]] == [
        ("My call", "transcription", "ValueError: broken file")
    ]
    assert len(view["daily"]) == 7
    assert view["server"] is None
    assert dashboard(me, scope="all").status_code == 403

    assert run_async(set_admin(me.email, True))
    everyone = dashboard(me, scope="all")
    assert everyone.json()["totals"]["runs"] >= 3
    assert "Secret title" not in everyone.text
    assert "secret detail" not in everyone.text
    server = everyone.json()["server"]
    checks = {c["name"]: c["status"] for c in server["checks"]}
    assert checks["Database"] in ("ok", "warning")
    assert "Queue" in checks
    routes = {r["route"] for r in server["requests"]["slowest"]}
    assert server["requests"]["count"] > 0
    assert not any(mine in route for route in routes)

    assert run_async(set_admin(me.email, False))
    assert dashboard(me).json()["server"] is None


def test_an_interrupted_run_counts_as_failed():
    me = Person("Ines")
    run_async(insert_run(RunTimer({"job_id": "cut-off", "user_id": me.id}).started()))
    assert dashboard(me).json()["totals"]["running"] == 1
    run_async(fail_interrupted_runs())
    view = dashboard(me).json()
    assert view["totals"]["failed"] == 1
    assert view["failures"][0]["stage"] == "interrupted"
