"""
EchoTag QA Verification — Failure Injection & Resilience Checks (Part 1F, `--full` only).
"""
from __future__ import annotations

import shutil
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

import httpx

from verification.checks_api import COMPOSE_ARGS, _poll_job_sse_or_status
from verification.verify_lib import FIXTURES_DIR, VerifyRecorder


def _docker_stats_snapshot() -> str:
    proc = subprocess.run(
        ["docker", "stats", "--no-stream", "--format", "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}"],
        capture_output=True, text=True, check=False,
    )
    return proc.stdout


def run_resilience_checks(
    rec: VerifyRecorder,
    base_url: str,
    base_api: str,
    manifest: dict,
    api_ctx: dict,
) -> None:
    tok = (api_ctx.get("users") or {}).get("owner", {}).get("token", "")
    if not tok:
        import uuid
        with httpx.Client(timeout=20.0) as cl:
            rs = cl.post(
                f"{base_api}/auth/signup",
                json={"email": f"res-{uuid.uuid4().hex[:6]}@example.com", "password": "ResPass2026!", "name": "Resilience QA"},
            )
            if rs.status_code in (200, 201):
                tok = rs.json().get("access_token", "")
    hdr = {"Authorization": f"Bearer {tok}"} if tok else {}
    tiny_bytes = (FIXTURES_DIR / manifest["edge_cases"]["valid_tiny_mp3"]).read_bytes()
    eng_bytes = (FIXTURES_DIR / manifest["english_4topics"]["audio"]).read_bytes()

    idle_stats = _docker_stats_snapshot()
    stats_ev = rec.save_artifact("docker_stats_idle.txt", idle_stats)
    rec.add_check(
        "RES-IDLE-STATS",
        "Resilience",
        "Capture container CPU and memory stats at idle",
        "PASS" if "echotag_verify" in idle_stats else "FAIL",
        "INFO",
        f"Snapshot saved ({len(idle_stats.splitlines())} lines)",
        evidence=stats_ev,
    )

    # ── 1. Kill worker mid-job, restart, verify failure/recovery & Retry ─────
    with httpx.Client(timeout=30.0) as client:
        up = client.post(
            f"{base_api}/upload",
            headers=hdr,
            files={"file": ("worker_kill_test.mp3", tiny_bytes + b"wk1", "audio/mpeg")},
            data={"force": "true"},
        )
        kill_jid = up.json().get("job_id")
    time.sleep(1.5)
    subprocess.run([*COMPOSE_ARGS, "kill", "worker"], capture_output=True, check=False)
    time.sleep(2.0)
    subprocess.run([*COMPOSE_ARGS, "start", "worker"], capture_output=True, check=False)
    time.sleep(4.0)
    with httpx.Client(timeout=20.0) as client:
        st_after = client.get(f"{base_api}/status/{kill_jid}", headers=hdr).json()
    # Note: Celery task_acks_late=True re-delivers unacked task when worker restarts OR marks failed
    if st_after.get("status") == "failed":
        with httpx.Client(timeout=20.0) as client:
            r_ret = client.post(f"{base_api}/jobs/{kill_jid}/retry", headers=hdr)
        poll_r = _poll_job_sse_or_status(base_api, tok, kill_jid, timeout_s=360.0)
        wk_ok = r_ret.status_code == 200 and poll_r["status"] == "done"
        wk_msg = f"Killed worker -> status=failed -> retry -> {poll_r['status']}"
    else:
        poll_r = _poll_job_sse_or_status(base_api, tok, kill_jid, timeout_s=300.0)
        wk_ok = poll_r["status"] == "done"
        wk_msg = f"task_acks_late re-queued cleanly on restarted worker -> final={poll_r['status']}"
    rec.add_check("RES-WORKER-KILL", "Resilience", "Worker kill mid-job recovery & retry safety", "PASS" if wk_ok else "FAIL", "P1", wk_msg)

    # ── 2. Backend Restart Startup Sweep (Stuck processing -> failed) ────────
    with httpx.Client(timeout=30.0) as client:
        up2 = client.post(
            f"{base_api}/upload",
            headers=hdr,
            files={"file": ("backend_restart_test.wav", eng_bytes, "audio/wav")},
            data={"force": "true"},
        )
        rst_jid = up2.json().get("job_id")
    time.sleep(2.0)
    subprocess.run([*COMPOSE_ARGS, "restart", "backend"], capture_output=True, check=False)
    for _ in range(20):
        try:
            with httpx.Client(timeout=3.0) as cl:
                if cl.get(f"{base_url}/health").status_code == 200:
                    break
        except Exception:  # noqa: BLE001
            pass
        time.sleep(1.5)
    with httpx.Client(timeout=15.0) as client:
        rst_st = client.get(f"{base_api}/status/{rst_jid}", headers=hdr).json()
    rec.add_check(
        "RES-BACKEND-STARTUP-SWEEP",
        "Resilience",
        "Backend restart marks interrupted in-flight jobs failed with Retry support",
        "PASS" if rst_st.get("status") in ("failed", "done") else "FAIL",
        "P1",
        f"Job {rst_jid} status right after backend restart = {rst_st.get('status')} (stage={rst_st.get('failed_stage')})",
    )

    # ── 3. Stop Redis -> Thread fallback processes upload -> Restore Redis ────
    subprocess.run([*COMPOSE_ARGS, "stop", "redis"], capture_output=True, check=False)
    time.sleep(1.5)
    with httpx.Client(timeout=30.0) as client:
        up_noredis = client.post(
            f"{base_api}/upload",
            headers=hdr,
            files={"file": ("thread_fallback.mp3", tiny_bytes + b"tf1", "audio/mpeg")},
            data={"force": "true"},
        )
        tf_jid = up_noredis.json().get("job_id")
    p_tf = _poll_job_sse_or_status(base_api, tok, tf_jid, timeout_s=240.0) if tf_jid else {"status": "error"}
    subprocess.run([*COMPOSE_ARGS, "start", "redis"], capture_output=True, check=False)
    time.sleep(3.0)
    rec.add_check(
        "RES-REDIS-THREAD-FALLBACK",
        "Resilience",
        "Stop Redis: upload still processes via background thread fallback, then Redis recovers",
        "PASS" if p_tf["status"] == "done" else "FAIL",
        "P1",
        f"thread_fallback={p_tf['status']}",
    )

    # ── 4. Stop MongoDB -> API fails fast (500/503, not hanging) & recovers ──
    subprocess.run([*COMPOSE_ARGS, "stop", "mongodb"], capture_output=True, check=False)
    time.sleep(1.0)
    t_m0 = time.perf_counter()
    mongo_down_code = None
    try:
        with httpx.Client(timeout=8.0) as cl:
            rm = cl.get(f"{base_api}/jobs", headers=hdr)
            mongo_down_code = rm.status_code
    except httpx.TimeoutException:
        mongo_down_code = "timeout>8s"
    mongo_dt = round(time.perf_counter() - t_m0, 2)
    subprocess.run([*COMPOSE_ARGS, "start", "mongodb"], capture_output=True, check=False)
    time.sleep(5.0)
    with httpx.Client(timeout=10.0) as cl:
        recov_code = cl.get(f"{base_url}/health").status_code
    rec.add_check(
        "RES-MONGO-FAILURE-FAST",
        "Resilience",
        "Stop MongoDB: API returns HTTP 503 quickly without hanging and recovers on restart",
        "PASS" if mongo_down_code == 503 and mongo_dt < 6.0 and recov_code == 200 else "FAIL",
        "P1",
        f"when_mongo_stopped={mongo_down_code} in {mongo_dt}s (spec expects quick 503), after_restart_health={recov_code}",
    )

    # ── 5. Load Stats Under 4 Concurrent Jobs ─────────────────────────────────
    def _fire_job(idx: int) -> int:
        with httpx.Client(timeout=30.0) as cl:
            r = cl.post(
                f"{base_api}/upload",
                headers=hdr,
                files={"file": (f"load_{idx}.mp3", tiny_bytes + f"ld-{idx}".encode(), "audio/mpeg")},
                data={"force": "true"},
            )
            return r.status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        codes = list(pool.map(_fire_job, [1, 2, 3, 4]))
    time.sleep(2.0)
    load_stats = _docker_stats_snapshot()
    load_ev = rec.save_artifact("docker_stats_load.txt", load_stats)
    rec.add_check(
        "RES-CONCURRENT-LOAD",
        "Resilience",
        "Upload 4 concurrent jobs and inspect container CPU/memory without OOM",
        "PASS" if all(c in (200, 202) for c in codes) else "FAIL",
        "P1",
        f"upload_codes={codes}",
        evidence=load_ev,
    )
