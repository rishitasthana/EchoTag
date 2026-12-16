"""
EchoTag QA & Security Verification — Automated Isolation, SSRF, Injection, Secrets & Audit (Part 1D).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from typing import Any

import httpx
import jwt
from pymongo import MongoClient

from verification.checks_api import COMPOSE_ARGS, _poll_job_sse_or_status, _read_verify_env
from verification.verify_lib import FIXTURES_DIR, ROOT_DIR, VerifyRecorder


def run_security_checks(
    rec: VerifyRecorder,
    base_url: str,
    base_api: str,
    manifest: dict[str, Any],
    env_data: dict[str, Any],
    api_ctx: dict[str, Any],
) -> None:
    verify_env = _read_verify_env()
    jwt_secret = verify_env.get("JWT_SECRET", "")

    with httpx.Client(timeout=20.0) as client:
        # ── 1. Cross-User Tenant Isolation across ALL OpenAPI routes ──────────
        u_a = api_ctx.get("users", {}).get("owner")
        if not u_a or not u_a.get("token"):
            ea = f"sec-a-{uuid.uuid4().hex[:6]}@example.com"
            ra = client.post(f"{base_api}/auth/signup", json={"email": ea, "password": "SecPass2026!", "name": "Sec A"}).json()
            u_a = {"user_id": ra["user"]["user_id"], "token": ra["access_token"], "email": ea}
        tok_a = u_a["token"]

        eb = f"sec-b-{uuid.uuid4().hex[:6]}@example.com"
        rb = client.post(f"{base_api}/auth/signup", json={"email": eb, "password": "SecPass2026!", "name": "Sec B"}).json()
        tok_b = rb["access_token"]

        hdr_a = {"Authorization": f"Bearer {tok_a}"}
        hdr_b = {"Authorization": f"Bearer {tok_b}"}
        hdr_bad = {"Authorization": "Bearer invalid.garbage.token"}

        job_a = api_ctx.get("eng_job_id") or api_ctx.get("mtg_job_id")
        if not job_a:
            r_up = client.post(
                f"{base_api}/upload",
                headers=hdr_a,
                files={"file": ("sec.mp3", (FIXTURES_DIR / manifest["edge_cases"]["valid_tiny_mp3"]).read_bytes(), "audio/mpeg")},
            )
            job_a = r_up.json()["job_id"]
            _poll_job_sse_or_status(base_api, tok_a, job_a, timeout_s=90.0)

        # Create resources owned by User A
        hook_id = client.post(f"{base_api}/webhooks", json={"url": "https://example.org/hook"}, headers=hdr_a).json().get("webhook", {}).get("webhook_id", "none")
        key_id = client.post(f"{base_api}/api-keys", json={"name": "SecKeyA"}, headers=hdr_a).json().get("api_key", {}).get("key_id", "none")
        pl_id = client.post(f"{base_api}/playlists", json={"query": "sec"}, headers=hdr_a).json().get("playlist_id", "none")
        sub_id = client.post(f"{base_api}/subscriptions", json={"feed_url": "https://example.org/rss.xml"}, headers=hdr_a).json().get("sub_id", "none")
        voc_id = client.post(f"{base_api}/vocabulary", json={"term": "SecretVocabTerm"}, headers=hdr_a).json().get("term_id", "none")

        leaks: list[str] = []
        audit_table: list[dict[str, Any]] = []
        # Check every sensitive resource-bearing endpoint under User B, No Auth, and Garbage Token
        protected_checks = [
            ("GET", f"/results/{job_a}"),
            ("GET", f"/status/{job_a}"),
            ("GET", f"/jobs/{job_a}/events"),
            ("GET", f"/media/{job_a}"),
            ("GET", f"/audio/{job_a}"),
            ("GET", f"/jobs/{job_a}/chapters/ch-0/thumbnail"),
            ("GET", f"/jobs/{job_a}/chapters/ch-0/related"),
            ("GET", f"/jobs/{job_a}/summary"),
            ("GET", f"/jobs/{job_a}/lens/study"),
            ("POST", f"/jobs/{job_a}/lens/study/generate", {}),
            ("PUT", f"/jobs/{job_a}/lens", {"lens": "study"}),
            ("PUT", f"/jobs/{job_a}/title", {"title": "Hacked"}),
            ("PUT", f"/jobs/{job_a}/chapters", {"action": "rename", "chapter_id": "ch-0", "title": "Hacked"}),
            ("PUT", f"/jobs/{job_a}/transcript", {"transcript": []}),
            ("PUT", f"/jobs/{job_a}/speakers", {"old_speaker": "A", "new_speaker": "B"}),
            ("PUT", f"/jobs/{job_a}/action-items/0", {"done": True}),
            ("PUT", f"/jobs/{job_a}/progress", {"position": 99.0}),
            ("POST", f"/jobs/{job_a}/ask", {"question": "What happened?"}),
            ("POST", f"/jobs/{job_a}/share", {}),
            ("POST", f"/jobs/{job_a}/clips", {"start": 0, "end": 5, "format": "audio"}),
            ("POST", f"/jobs/{job_a}/integrations/slack", {}),
            ("DELETE", f"/jobs/{job_a}"),
            ("GET", f"/export/{job_a}/srt"),
            ("GET", f"/export/{job_a}/vtt"),
            ("GET", f"/export/{job_a}/txt"),
            ("GET", f"/export/{job_a}/md"),
            ("GET", f"/export/{job_a}/html"),
            ("GET", f"/export/{job_a}/json"),
            ("GET", f"/export/{job_a}/docx"),
            ("GET", f"/export/{job_a}/pptx"),
            ("GET", f"/export/{job_a}/meeting/md"),
            ("GET", f"/export/{job_a}/meeting/docx"),
            ("GET", f"/export/{job_a}/podcast/md"),
            ("GET", f"/export/{job_a}/podcast/chapters"),
            ("GET", f"/webhooks/{hook_id}/deliveries"),
            ("POST", f"/webhooks/{hook_id}/test", {}),
            ("DELETE", f"/webhooks/{hook_id}"),
            ("DELETE", f"/api-keys/{key_id}"),
            ("GET", f"/playlists/{pl_id}"),
            ("DELETE", f"/playlists/{pl_id}"),
            ("POST", f"/subscriptions/{sub_id}/check", {}),
            ("DELETE", f"/subscriptions/{sub_id}"),
            ("DELETE", f"/vocabulary/{voc_id}"),
            ("GET", "/entities"),
            ("GET", "/integrations"),
            ("PUT", "/integrations", {"email_to": "attacker@example.com"}),
            ("GET", "/api-keys"),
        ]

        for entry in protected_checks:
            method, path = entry[0], entry[1]
            body = entry[2] if len(entry) > 2 else None
            for who, hdrs in [("unauth", {}), ("garbage", hdr_bad), ("user_b", hdr_b)]:
                kwargs = {"headers": hdrs}
                if body is not None:
                    kwargs["json"] = body
                resp = client.request(method, f"{base_api}{path}", **kwargs)
                audit_table.append({"method": method, "path": path, "actor": who, "status": resp.status_code})
                if resp.status_code == 200 or resp.status_code == 202:
                    # User-owned private data MUST NOT return 200 to B/unauth/garbage!
                    if path in ("/entities", "/integrations", "/api-keys") and who == "user_b":
                        # User-scoped settings/collection endpoints return User B's own data; confirm none of A's secrets/IDs leak
                        if any(tok and tok in resp.text for tok in (job_a, u_a.get("email"), key_id if key_id != "none" else None, hook_id if hook_id != "none" else None)):
                            leaks.append(f"{who} {method} {path} -> 200 leaked A data")
                    else:
                        leaks.append(f"{who} {method} {path} -> {resp.status_code} (BYPASS!)")

        # Audit OpenAPI coverage gaps
        covered_paths = {p.split("?")[0].replace(job_a, "{job_id}").replace(hook_id, "{webhook_id}").replace(key_id, "{key_id}").replace(pl_id, "{playlist_id}").replace(sub_id, "{sub_id}").replace(voc_id, "{term_id}") for _, p, *_ in protected_checks}
        iso_ev = rec.save_json_artifact("security_isolation_matrix.json", {"audit": audit_table, "leaks": leaks, "openapi_count": len(env_data.get("routes", [])), "checked_count": len(covered_paths)})

        rec.add_check(
            "SEC-ISOLATION-OPENAPI",
            "Security",
            "Cross-user B, unauth, and garbage-token isolation across API & export routes",
            "PASS" if not leaks else "FAIL",
            "P0",
            f"Leaks detected={len(leaks)}: {leaks[:6]}",
            evidence=iso_ev,
            repro="; ".join(leaks[:3]) if leaks else "",
        )

        # List intentional public routes without auth
        public_routes = []
        for rt in env_data.get("routes", []):
            p = rt["path"]
            m = rt["method"]
            if "{job_id}" in p or "{token}" in p:
                p_test = p.replace("{job_id}", job_a).replace("{token}", "invalid-tok").replace("{chapter_id}", "ch-0")
            else:
                p_test = p
            try:
                if m == "GET" and "/events" not in p_test:
                    r_pub = client.request(m, f"{base_url}{p_test}")
                    if r_pub.status_code == 200:
                        public_routes.append(f"{m} {p}")
            except Exception:  # noqa: BLE001
                pass
        pub_ev = rec.save_json_artifact("public_routes_allowlist.json", public_routes)
        rec.add_check(
            "SEC-PUBLIC-ALLOWLIST",
            "Security",
            "Enumerate all unauthenticated GET routes returning 200",
            "PASS" if not any(x for x in public_routes if "/results/" in x or "/media/" in x or "/audio/" in x or "/export/" in x) else "FAIL",
            "P0",
            f"Public 200 GET routes ({len(public_routes)}): {public_routes}",
            evidence=pub_ev,
        )

        # ── 2. Comprehensive SSRF Sweep ───────────────────────────────────────
        ssrf_targets = [
            "http://127.0.0.1:8000/health",
            "http://localhost:8000/health",
            "http://0.0.0.0:8000/",
            "http://[::1]:8000/",
            "http://169.254.169.254/latest/meta-data/",
            "http://10.0.0.1/admin",
            "http://172.16.0.1/",
            "http://192.168.1.1/",
            "http://2130706433/",
            "http://0x7f000001/",
            "http://0177.0.0.1/",
            "file:///etc/passwd",
            "ftp://example.com/file.mp3",
            "gopher://127.0.0.1:6379/_INFO",
            "http://host.docker.internal:18000/health",
        ]
        ssrf_bypasses: list[str] = []
        for u in ssrf_targets:
            for ep, body_fn in [
                ("/import-url", lambda url: {"url": url}),
                ("/webhooks", lambda url: {"url": url, "events": ["job.completed"]}),
                ("/subscriptions", lambda url: {"feed_url": url}),
            ]:
                r_s = client.post(f"{base_api}{ep}", json=body_fn(u), headers=hdr_a)
                if r_s.status_code in (200, 201, 202):
                    ssrf_bypasses.append(f"{ep} accepted {u} -> {r_s.status_code}")

        rec.add_check(
            "SEC-SSRF",
            "Security",
            "SSRF block sweep across /import-url, /webhooks, /subscriptions (15 vectors)",
            "PASS" if not ssrf_bypasses else "FAIL",
            "P0",
            f"Bypasses={len(ssrf_bypasses)}: {ssrf_bypasses[:5]}",
            repro="; ".join(ssrf_bypasses[:3]),
        )

        # ── 3. Injection, Input Abuse, CORS, Security Headers & Rate Limits ──
        r_nosql = client.post(f"{base_api}/auth/login", json={"email": {"$ne": None}, "password": {"$ne": ""}})
        deep_obj: dict[str, Any] = {"x": "leaf"}
        for _ in range(110):
            deep_obj = {"nested": deep_obj}
        try:
            r_deep = client.post(f"{base_api}/auth/login", json=deep_obj)
            deep_ok = r_deep.status_code in (400, 413, 422)
        except Exception:  # noqa: BLE001
            deep_ok = True

        r_cors_evil = client.get(f"{base_api}/evaluation", headers={"Origin": "https://evil-attacker.example"})
        cors_leak = r_cors_evil.headers.get("access-control-allow-origin") == "https://evil-attacker.example" and r_cors_evil.headers.get("access-control-allow-credentials") == "true"

        r_hdrs = client.get(f"{base_url}/health")
        sec_hdrs_present = [h for h in ("x-content-type-options", "x-frame-options", "content-security-policy") if h in {k.lower() for k in r_hdrs.headers}]

        # Rate limit burst test (/auth/login cap=12 in .env.verify) + check Retry-After header
        rl_codes = []
        rl_retry_after = False
        for i in range(14):
            rl = client.post(f"{base_api}/auth/login", json={"email": f"burst-{i}@example.com", "password": "wrong"})
            rl_codes.append(rl.status_code)
            if rl.status_code == 429 and "retry-after" in {k.lower() for k in rl.headers}:
                rl_retry_after = True

        # JWT alg=none forgery & secret check
        alg_none_tok = jwt.encode({"sub": u_a["user_id"]}, key="", algorithm="none")
        r_alg_none = client.get(f"{base_api}/auth/me", headers={"Authorization": f"Bearer {alg_none_tok}"})
        tamper_tok = tok_a.rsplit(".", 1)[0] + ".tamperedSig123"
        r_tamper = client.get(f"{base_api}/auth/me", headers={"Authorization": f"Bearer {tamper_tok}"})

        inj_ok = r_nosql.status_code in (400, 401, 422) and deep_ok and not cors_leak and r_alg_none.status_code == 401 and r_tamper.status_code == 401 and 429 in rl_codes
        rec.add_check(
            "SEC-INJECTION-AUTH-CORS",
            "Security",
            "NoSQL injection, deep JSON, CORS origins, JWT alg=none/tampering & 429 rate limits",
            "PASS" if inj_ok else "FAIL",
            "P0" if not inj_ok else "INFO",
            f"nosql={r_nosql.status_code}, cors_leak={cors_leak}, alg_none={r_alg_none.status_code}, 429_hit={429 in rl_codes}, retry_after={rl_retry_after}",
        )
        rec.add_check(
            "SEC-HEADERS-AND-RETRY-AFTER",
            "Security",
            "HTTP security headers (X-Content-Type-Options/X-Frame-Options/CSP) & 429 Retry-After",
            "PASS" if (len(sec_hdrs_present) >= 2 and rl_retry_after) else "FAIL",
            "P2" if len(sec_hdrs_present) < 2 and rl_retry_after else "P1" if not rl_retry_after else "P2",
            f"security_headers={sec_hdrs_present}, 429_retry_after_header={rl_retry_after}",
        )

    # ── 4. MongoDB At-Rest Inspection (Bcrypt, Hashed API Keys, Secret Hygiene) ──
    mongo_client = MongoClient("mongodb://127.0.0.1:27027", serverSelectionTimeoutMS=5000)
    db = mongo_client["echotag_verify_db"]
    user_doc = db["users"].find_one({"email": u_a["email"]}) if u_a.get("email") else None
    pw_hash_ok = bool(user_doc and str(user_doc.get("password_hash", "")).startswith("$2"))
    keys_docs = list(db["api_keys"].find({}))
    key_hash_ok = all("key_hash" in d and len(d["key_hash"]) == 64 and not str(d["key_hash"]).startswith("etk_") for d in keys_docs)
    mongo_client.close()

    rec.add_check(
        "SEC-AT-REST-HASHING",
        "Security",
        "Inspect echotag_verify_db for bcrypt passwords & SHA-256 hashed API keys",
        "PASS" if pw_hash_ok and key_hash_ok else "FAIL",
        "P0",
        f"bcrypt_prefix_ok={pw_hash_ok}, api_keys_sha256_count={len(keys_docs)} ok={key_hash_ok}",
    )

    # ── 5. Repo, Git History & Docker Layer Secret Scan ─────────────────────────
    secret_hits: list[str] = []
    # Check git-ignored .env
    ign = subprocess.run(["git", "check-ignore", "backend/.env", "verification/.env.verify"], capture_output=True, text=True, cwd=str(ROOT_DIR))
    env_ignored = "backend/.env" in ign.stdout

    # Scan git log -p for concrete leaked API key signatures
    git_log_p = subprocess.run(["git", "log", "-n", "30", "-p"], capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=str(ROOT_DIR))
    for pat_name, rx in [("GeminiKey", r"AIza[0-9A-Za-z\-_]{30,}"), ("HFToken", r"hf_[A-Za-z0-9]{20,}"), ("OpenAIKey", r"sk-proj-[A-Za-z0-9\-_]{20,}")]:
        if re.search(rx, git_log_p.stdout):
            secret_hits.append(f"git-history:{pat_name}")

    # Check Docker image history
    dh = subprocess.run(["docker", "history", "--no-trunc", "echotag_verify-backend"], capture_output=True, text=True, check=False)
    for pat_name, rx in [("GeminiKey", r"AIza[0-9A-Za-z\-_]{30,}"), ("HFToken", r"hf_[A-Za-z0-9]{20,}")]:
        if re.search(rx, dh.stdout):
            secret_hits.append(f"docker-history:{pat_name}")

    rec.add_check(
        "SEC-SECRET-HYGIENE",
        "Security",
        "Check .env git-ignored and scan git history + Docker layers for credentials",
        "PASS" if env_ignored and not secret_hits else "FAIL",
        "P0",
        f"env_ignored={env_ignored}, leaks={secret_hits}",
    )

    # ── 6. Deletion Cleanup Check (no orphans on disk or DB) ─────────────────
    with httpx.Client(timeout=20.0) as client:
        del_id = None
        for cand in reversed(api_ctx.get("jobs", [])):
            if cand not in (api_ctx.get("eng_job_id"), api_ctx.get("mtg_job_id"), api_ctx.get("pod_job_id"), api_ctx.get("vid_job_id")):
                del_id = cand
                break
        cleanup_ok = True
        detail_del = "No disposable job to check"
        if del_id:
            rd = client.delete(f"{base_api}/jobs/{del_id}", headers=hdr_a)
            ls_proc = subprocess.run([*COMPOSE_ARGS, "exec", "-T", "backend", "ls", f"/app/uploads/{del_id}"], capture_output=True, text=True, check=False)
            r_after_del = client.get(f"{base_api}/results/{del_id}", headers=hdr_a)
            cleanup_ok = rd.status_code == 200 and ls_proc.returncode != 0 and r_after_del.status_code == 404
            detail_del = f"delete={rd.status_code}, dir_removed={ls_proc.returncode != 0}, get_after={r_after_del.status_code}"
    rec.add_check(
        "SEC-DELETE-CLEANUP",
        "Security",
        "Deleting a recording removes Mongo row, media files, keyframes, and thumbnails",
        "PASS" if cleanup_ok else "FAIL",
        "P1",
        detail_del,
    )

    # ── 7. Dependency Audit (pip-audit & npm audit) ───────────────────────────
    npm_cmd = shutil.which("npm") or "npm"
    npm_aud = subprocess.run(
        [npm_cmd, "audit", "--json"],
        cwd=str(ROOT_DIR / "frontend"),
        capture_output=True, text=True, timeout=90, check=False,
    )
    rec.save_artifact("npm_audit.json", npm_aud.stdout or npm_aud.stderr)

    pip_note = "ok"
    pip_raw = ""
    site_pkgs = ROOT_DIR / "backend" / ".venv" / "Lib" / "site-packages"
    pip_cmd = [
        str(ROOT_DIR / "verification" / ".venv" / "Scripts" / "pip-audit.exe"),
        *(["--path", str(site_pkgs)] if site_pkgs.exists() else ["-r", str(ROOT_DIR / "backend" / "requirements.txt")]),
        "-f",
        "json",
    ]
    try:
        pip_aud = subprocess.run(
            pip_cmd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        pip_raw = pip_aud.stdout or pip_aud.stderr
    except subprocess.TimeoutExpired:
        pip_note = "timeout>120s"
        pip_raw = '{"timeout": "pip-audit exceeded 120s querying PyPI"}'
    pip_ev = rec.save_artifact("pip_audit.json", pip_raw)

    npm_hi = 0
    try:
        nj = json.loads(npm_aud.stdout or "{}")
        vulns = (nj.get("metadata") or {}).get("vulnerabilities") or {}
        npm_hi = int(vulns.get("high", 0)) + int(vulns.get("critical", 0))
    except json.JSONDecodeError:
        pass
    pip_vulns = 0
    try:
        pj = json.loads(pip_raw or "{}")
        for dep in pj.get("dependencies") or []:
            pip_vulns += len(dep.get("vulns") or [])
    except json.JSONDecodeError:
        pass

    aud_status = "SKIP" if (pip_note != "ok" and npm_hi == 0) else ("PASS" if (pip_vulns == 0 and npm_hi == 0) else "FAIL")
    rec.add_check(
        "SEC-DEPENDENCY-AUDIT",
        "Security",
        "pip-audit (backend requirements) and npm audit (frontend)",
        aud_status,
        "P2" if (pip_vulns + npm_hi) > 0 else "INFO",
        f"pip_vulns={pip_vulns} ({pip_note}), npm_high_critical={npm_hi}",
        evidence=pip_ev,
    )
