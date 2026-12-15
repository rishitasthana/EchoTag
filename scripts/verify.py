#!/usr/bin/env python3
"""
EchoTag Isolated QA & Security Verification Runner (Part 1).

Usage:
  python scripts/verify.py --quick
  python scripts/verify.py --full
  python scripts/verify.py --only security
  python scripts/verify.py --full --no-teardown
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import httpx

from verification.checks_api import (
    COMPOSE_ARGS,
    run_api_and_quality_checks,
    run_environment_checks,
)
from verification.checks_browser import run_browser_checks
from verification.checks_resilience import run_resilience_checks
from verification.checks_security import run_security_checks
from verification.fixtures_gen import generate_all_fixtures
from verification.verify_lib import FIXTURES_DIR, VerifyRecorder

BASE_URL = "http://127.0.0.1:18000"
BASE_API = f"{BASE_URL}/api/v1"
FE_URL = "http://127.0.0.1:13000"


def _ensure_stack_up(rec: VerifyRecorder, *, rebuild: bool = False) -> bool:
    t0 = time.perf_counter()
    ps = subprocess.run([*COMPOSE_ARGS, "ps", "-q"], capture_output=True, text=True, check=False)
    if not ps.stdout.strip() or rebuild:
        img_check = subprocess.run(["docker", "images", "-q", "echotag_verify-backend"], capture_output=True, text=True, check=False)
        need_build = rebuild or not img_check.stdout.strip()
        cmd = [*COMPOSE_ARGS, "up", "-d", "--remove-orphans"]
        if need_build:
            cmd.insert(cmd.index("-d"), "--build")
        else:
            cmd.insert(cmd.index("-d"), "--no-build")
        up = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if up.returncode != 0:
            rec.add_check(
                "STACK-BOOT",
                "Environment",
                "Bring up isolated echotag_verify Docker Compose stack",
                "FAIL",
                "P0",
                f"docker compose up failed: {up.stderr[-400:]}",
            )
            return False

    # Wait up to 90s for backend /health & frontend HTTP 200
    deadline = time.perf_counter() + 90.0
    ready = False
    while time.perf_counter() < deadline:
        try:
            with httpx.Client(timeout=3.0) as cl:
                h = cl.get(f"{BASE_URL}/health")
                f = cl.get(f"{FE_URL}/")
                if h.status_code == 200 and f.status_code == 200:
                    ready = True
                    break
        except Exception:  # noqa: BLE001
            pass
        time.sleep(2.0)

    rec.add_check(
        "STACK-BOOT",
        "Environment",
        "Isolated echotag_verify stack cold-start & health readiness",
        "PASS" if ready else "FAIL",
        "P0",
        f"Ready={ready} in {round(time.perf_counter() - t0, 2)}s (ports 18000/13000/27027/6390)",
        duration_s=time.perf_counter() - t0,
    )
    return ready


def _teardown_stack() -> None:
    subprocess.run([*COMPOSE_ARGS, "down", "-v", "--remove-orphans"], capture_output=True, check=False)


def main() -> int:
    parser = argparse.ArgumentParser(description="EchoTag QA & Security Verification Suite")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--quick", action="store_true", help="Quick (~15 min) stack, API, security, Playwright & quality pass")
    group.add_argument("--full", action="store_true", help="Full pass including cross-browser Firefox/WebKit & failure injection")
    parser.add_argument("--only", choices=["env", "fixtures", "api", "security", "browser", "resilience"], help="Run a single verification area")
    parser.add_argument("--regen-fixtures", action="store_true", help="Force regenerate TTS/video/edge-case fixtures")
    parser.add_argument("--rebuild", action="store_true", help="Force rebuild Docker images before running")
    parser.add_argument("--no-teardown", action="store_true", help="Keep echotag_verify stack running after finishing")
    args = parser.parse_args()

    mode = "full" if args.full else ("only:" + args.only if args.only else "quick")
    rec = VerifyRecorder(mode=mode)
    rec.needs_human.extend([
        "Judge semantic sense and readability of auto-generated chapter titles and AI study notes on non-synthetic audio.",
        "Open exported .docx and .pptx files in Microsoft Word / PowerPoint (or LibreOffice) to inspect visual slide formatting.",
        "Verify real physical microphone hardware capture and mobile speaker/headphone routing.",
        "Verify real iPhone / iOS Safari PWA Home-Screen install and offline behavior.",
    ])

    print(f"\n=== EchoTag Verification Run {rec.run_id} (mode={mode}) ===\n")

    try:
        # Step 1: Fixtures
        t_fx = time.perf_counter()
        manifest = generate_all_fixtures(force=args.regen_fixtures)
        fx_ev = rec.save_json_artifact("fixtures_manifest.json", manifest)
        rec.add_check(
            "FIXTURES-GEN",
            "Fixtures",
            "Generate deterministic speech, multi-topic MP4 video, meeting, podcast & edge fixtures",
            "PASS" if manifest.get("complete") else "FAIL",
            "P1",
            f"tts={manifest.get('tts_engine')}, eng_dur={manifest['english_4topics']['duration_s']}s, hi={manifest['multilingual']['hindi']['status']}, ta={manifest['multilingual']['tamil']['status']}",
            duration_s=time.perf_counter() - t_fx,
            evidence=fx_ev,
        )
        if args.only == "fixtures":
            report_p, json_p = rec.write_outputs()
            print(f"\nReport: {report_p}\nResults: {json_p}")
            return 0 if rec.summary_counts()["FAIL"] == 0 else 1

        # Step 2: Ensure isolated stack is up
        if not _ensure_stack_up(rec, rebuild=args.rebuild):
            report_p, json_p = rec.write_outputs()
            print(f"\nStack failed to boot. Report: {report_p}")
            return 1

        run_mode = "full" if args.full else "quick"
        env_data = {}
        api_ctx = {}

        import traceback
        if args.only in (None, "env"):
            try:
                env_data = run_environment_checks(rec, BASE_URL, BASE_API, mode="full" if args.full or args.only == "env" else "quick")
            except Exception as exc:  # noqa: BLE001
                tb_ev = rec.save_artifact("env_suite_traceback.txt", traceback.format_exc())
                rec.add_check("ENV-SUITE", "Environment", "Environment verification suite", "FAIL", "P1", f"{type(exc).__name__}: {exc}", evidence=tb_ev)
        else:
            with httpx.Client(timeout=10.0) as cl:
                env_data["openapi"] = cl.get(f"{BASE_URL}/openapi.json").json()

        if args.only in (None, "api"):
            try:
                api_ctx = run_api_and_quality_checks(rec, BASE_URL, BASE_API, manifest, mode=run_mode)
            except Exception as exc:  # noqa: BLE001
                tb_ev = rec.save_artifact("api_suite_traceback.txt", traceback.format_exc())
                rec.add_check("API-SUITE", "Functional API", "API & Quality suite execution", "FAIL", "P1", f"{type(exc).__name__}: {exc}", evidence=tb_ev)
        else:
            api_ctx = {"jobs": [], "users": {}}

        if args.only in (None, "security"):
            try:
                run_security_checks(rec, BASE_URL, BASE_API, manifest, env_data, api_ctx)
            except Exception as exc:  # noqa: BLE001
                tb_ev = rec.save_artifact("sec_suite_traceback.txt", traceback.format_exc())
                rec.add_check("SEC-SUITE", "Security", "Security verification suite execution", "FAIL", "P0", f"{type(exc).__name__}: {exc}", evidence=tb_ev)

        if args.only in (None, "browser"):
            try:
                run_browser_checks(rec, FE_URL, BASE_API, manifest, api_ctx, mode=run_mode)
            except Exception as exc:  # noqa: BLE001
                tb_ev = rec.save_artifact("ui_suite_traceback.txt", traceback.format_exc())
                rec.add_check("UI-SUITE", "Frontend UI", "Playwright browser verification suite", "FAIL", "P1", f"{type(exc).__name__}: {exc}", evidence=tb_ev)

        if (args.full and args.only is None) or args.only == "resilience":
            try:
                run_resilience_checks(rec, BASE_URL, BASE_API, manifest, api_ctx)
            except Exception as exc:  # noqa: BLE001
                tb_ev = rec.save_artifact("res_suite_traceback.txt", traceback.format_exc())
                rec.add_check("RES-SUITE", "Resilience", "Resilience & failure injection suite", "FAIL", "P1", f"{type(exc).__name__}: {exc}", evidence=tb_ev)

    finally:
        if not args.no_teardown and not args.only == "fixtures":
            print("\n[verify] Tearing down isolated echotag_verify stack and volumes...")
            _teardown_stack()

    report_p, json_p = rec.write_outputs()
    counts = rec.summary_counts()
    print(f"\n=== Verdict: {rec.verdict()} | Counts: {counts} ===")
    print(f"Report:  {report_p}")
    print(f"Results: {json_p}")
    return 0 if (counts["P0"] == 0 and counts["P1"] == 0) else 1


if __name__ == "__main__":
    raise SystemExit(main())
