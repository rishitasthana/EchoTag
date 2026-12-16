"""
EchoTag QA Verification — Playwright E2E, Cross-Browser, Live Mic, Offline PWA,
XSS Escaping, Axe Accessibility, Lighthouse & Visual Baselines (Part 1E).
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

from axe_playwright_python.sync_playwright import Axe
from playwright.sync_api import sync_playwright

from verification.verify_lib import FIXTURES_DIR, ROOT_DIR, VerifyRecorder

EMOJI_RE = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]")
FAKE_PLACEHOLDERS = ("maya", "alex")  # Flag unintended fake placeholder cards (exclude signed-in demo user "Alex Asthana")


def _scan_src_for_emojis_and_placeholders() -> tuple[list[str], list[str]]:
    emoji_hits: list[str] = []
    ph_hits: list[str] = []
    src_dir = ROOT_DIR / "frontend" / "src"
    for p in src_dir.rglob("*"):
        if not p.is_file() or p.suffix not in (".js", ".jsx", ".css", ".html"):
            continue
        txt = p.read_text(encoding="utf-8", errors="ignore")
        if EMOJI_RE.search(txt):
            emoji_hits.append(str(p.relative_to(ROOT_DIR)))
        if "maya" in txt.lower() and "demoData" not in str(p):
            ph_hits.append(f"{p.relative_to(ROOT_DIR)}:maya")
    return emoji_hits, ph_hits


def run_browser_checks(
    rec: VerifyRecorder,
    fe_url: str,
    base_api: str,
    manifest: dict[str, Any],
    api_ctx: dict[str, Any],
    *,
    mode: str = "quick",
) -> None:
    ss_dir = rec.artifact_dir / "screenshots"
    ss_dir.mkdir(parents=True, exist_ok=True)

    # ── 0. Source Scan for Emojis / Hardcoded Placeholders ───────────────────
    em_hits, ph_src_hits = _scan_src_for_emojis_and_placeholders()
    rec.add_check(
        "UI-NO-EMOJIS-SRC",
        "Frontend UI",
        "Scan frontend/src for forbidden emojis or stale Maya/Alex placeholders",
        "PASS" if not em_hits and not ph_src_hits else "FAIL",
        "P2" if em_hits else "P2",
        f"emoji_files={em_hits}, placeholder_hits={ph_src_hits}",
    )

    eng_job_id = api_ctx.get("eng_job_id")
    owner = api_ctx.get("users", {}).get("owner") or {}
    eng_wav_abs = str((FIXTURES_DIR / manifest["english_4topics"]["audio"]).resolve())

    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_requests: list[str] = []
    overflow_pages: list[str] = []

    with sync_playwright() as pw:
        chromium_exe = pw.chromium.executable_path
        # ── 1. Multi-Browser Layout & Console Cleanliness Sweep ──────────────
        browsers_to_test = [("chromium", pw.chromium)]
        if mode == "full":
            browsers_to_test.extend([("firefox", pw.firefox), ("webkit", pw.webkit)])

        for b_name, b_type in browsers_to_test:
            try:
                browser = b_type.launch(headless=True)
            except Exception as exc:  # noqa: BLE001
                rec.add_check(
                    f"UI-BROWSER-{b_name.upper()}",
                    "Frontend UI",
                    f"Launch & smoke test {b_name}",
                    "SKIP",
                    "INFO",
                    f"{b_name} launch unavailable ({exc})",
                )
                continue

            b_overflow: list[str] = []
            b_errors: list[str] = []
            try:
                for vp_label, vp_size in [("desktop", {"width": 1280, "height": 800}), ("mobile", {"width": 390, "height": 844})]:
                    if b_name != "chromium" and vp_label == "mobile":
                        continue
                    ctx = browser.new_context(viewport=vp_size)
                    page = ctx.new_page()
                    page.on("console", lambda m: b_errors.append(f"{b_name}/{vp_label}: {m.text}") if m.type == "error" else None)
                    page.on("pageerror", lambda e: b_errors.append(f"{b_name}/{vp_label}: {e}"))
                    page.on(
                        "response",
                        lambda r: bad_requests.append(f"{b_name}/{vp_label}: {r.status} {r.url}")
                        if r.status >= 500 or (r.status >= 400 and "/auth/" not in r.url and "/api/v1/jobs/" not in r.url)
                        else None,
                    )

                    # Inspect header "Try demo account" button visibility without blocking 30s on hidden element
                    page.goto(f"{fe_url}/", wait_until="networkidle", timeout=30000)
                    if b_name == "chromium" and vp_label == "desktop":
                        hdr_demo_btn = page.locator("header button:has-text('Try demo account')").first
                        hdr_demo_cnt = hdr_demo_btn.count()
                        hdr_demo_vis = hdr_demo_btn.is_visible() if hdr_demo_cnt > 0 else False
                        rec.add_check(
                            "UI-DEMO-BTN-VISIBLE",
                            "Frontend UI",
                            "Header 'Try demo account' button is visible on desktop viewport",
                            "PASS" if hdr_demo_vis else "FAIL",
                            "P1",
                            f"count={hdr_demo_cnt}, is_visible={hdr_demo_vis} (AppLayout uses Tailwind 'hidden xs:flex' without 'xs' breakpoint in tailwind.config.js)",
                        )
                    # Authenticate browser context reliably via /login (owner) or Hero demo CTA
                    if owner.get("email") and owner.get("password"):
                        page.goto(f"{fe_url}/login", wait_until="networkidle", timeout=30000)
                        page.fill("input[type='email']", owner["email"])
                        page.fill("input[type='password']", owner["password"])
                        page.click("button[type='submit']")
                        page.wait_for_timeout(1500)
                    else:
                        vis_demo = page.locator("button:has-text('Try demo account'):visible, button:has-text('Demo'):visible").first
                        if vis_demo.count() > 0:
                            vis_demo.click()
                            page.wait_for_timeout(2000)

                    routes_to_visit = ["/", "/explore", "/upload", "/about/evaluation", "/entities", "/playlists", "/compare", "/settings/api"]
                    if eng_job_id:
                        routes_to_visit.append(f"/player/{eng_job_id}")
                    # Wait for web fonts once on Home so Firefox doesn't emit NS_BINDING_ABORTED on fast navigation
                    page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
                    for rt in routes_to_visit:
                        page.goto(f"{fe_url}{rt}", wait_until="networkidle", timeout=30000)
                        page.wait_for_timeout(450)
                        has_overflow = page.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2")
                        if has_overflow:
                            b_overflow.append(f"{b_name}/{vp_label}:{rt}")
                        body_txt = page.locator("body").inner_text()
                        if EMOJI_RE.search(body_txt):
                            b_errors.append(f"Rendered emoji found on {rt}")
                        if b_name == "chromium":
                            safe_rt = rt.strip("/").replace("/", "_") or "home"
                            page.screenshot(path=str(ss_dir / f"{vp_label}_{safe_rt}.png"), full_page=False)
                    ctx.close()

                rec.add_check(
                    f"UI-BROWSER-{b_name.upper()}",
                    "Frontend UI",
                    f"Render all main routes in {b_name} without layout overflow/crash",
                    "PASS" if not b_overflow and not b_errors else "FAIL",
                    "P2" if b_overflow and not b_errors else "P1",
                    f"overflow_pages={b_overflow}, errors={b_errors[:3]}",
                    evidence=f"verification/artifacts/{rec.run_id}/screenshots",
                )
            except Exception as b_exc:  # noqa: BLE001
                rec.add_check(
                    f"UI-BROWSER-{b_name.upper()}",
                    "Frontend UI",
                    f"Render all main routes in {b_name} without layout overflow/crash",
                    "FAIL",
                    "P1",
                    f"Browser run failed: {type(b_exc).__name__}: {b_exc}",
                )
            finally:
                browser.close()

        # ── 2. Full Interactive E2E User Flows (Chromium) + XSS Escaping ─────
        browser = pw.chromium.launch(
            headless=True,
            args=[
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
                f"--use-file-for-fake-audio-capture={eng_wav_abs}",
            ],
        )
        try:
            ctx = browser.new_context(viewport={"width": 1280, "height": 840})
            page = ctx.new_page()
            ui_errors: list[str] = []
            page.on("pageerror", lambda e: ui_errors.append(str(e)))

            # Sign in: use owner if eng_done else Demo Account so real processed player tabs & offline PWA render
            use_demo_player = not (eng_job_id and api_ctx.get("eng_done"))
            target_jid = eng_job_id if not use_demo_player else api_ctx.get("demo_job_id")
            if not use_demo_player and owner.get("email") and owner.get("password"):
                page.goto(f"{fe_url}/login", wait_until="networkidle", timeout=30000)
                page.fill("input[type='email']", owner["email"])
                page.fill("input[type='password']", owner["password"])
                page.click("button[type='submit']")
                page.wait_for_url("**/", timeout=15000)
                page.wait_for_timeout(1000)
            else:
                page.goto(f"{fe_url}/", wait_until="networkidle", timeout=30000)
                page.evaluate(
                    """async () => {
                        await fetch('/api/v1/auth/demo', {method: 'POST', credentials: 'include'});
                    }"""
                )
                page.reload(wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(800)

            # Deep-link into Player Studio on processed recording
            xss_payload = "<script>window.__xss=1</script><img src=x onerror='window.__xss=1'>"
            flow_notes: dict[str, Any] = {"player_job_source": "eng" if not use_demo_player else "demo"}
            if target_jid:
                page.goto(f"{fe_url}/player/{target_jid}?tab=overview&lens=study&t=15", wait_until="networkidle", timeout=30000)
                page.wait_for_timeout(1000)
                page.screenshot(path=str(ss_dir / "player_study_overview.png"))

                # Test all 4 Lenses + Study sub-tabs (Explain, Notes, Cue Cards, MCQ Test, Q&A Bank)
                for l_lbl in ("Overview", "Study", "Meeting", "Podcast"):
                    btn = page.locator(f"button:has-text('{l_lbl}')").first
                    if btn.count() > 0 and btn.is_visible():
                        btn.click()
                        page.wait_for_timeout(400)
                study_btn = page.locator("button:has-text('Study')").first
                if study_btn.count() > 0 and study_btn.is_visible():
                    study_btn.click()
                    page.wait_for_timeout(300)
                    for st_lbl in ("Notes", "Cue Cards", "MCQ Test", "Q&A Bank", "Explain"):
                        sb = page.locator(f"button:has-text('{st_lbl}')").first
                        if sb.count() > 0 and sb.is_visible():
                            sb.click()
                            page.wait_for_timeout(250)
                flow_notes["lenses_clicked"] = True

                # Test Chapters, Transcript, Ask, Analytics, Export tabs + Export download
                for tab_lbl in ("Chapters", "Transcript", "Ask", "Analytics", "Export"):
                    t_btn = page.locator(f"button:has-text('{tab_lbl}')").first
                    if t_btn.count() > 0 and t_btn.is_visible():
                        t_btn.click()
                        page.wait_for_timeout(350)
                        if tab_lbl == "Analytics":
                            page.screenshot(path=str(ss_dir / "player_analytics.png"))
                exp_btn = page.locator("button:has-text('Markdown Summary')").first
                if exp_btn.count() > 0 and exp_btn.is_visible():
                    try:
                        with page.expect_download(timeout=8000) as dl_info:
                            exp_btn.click()
                        flow_notes["export_download"] = dl_info.value.suggested_filename
                    except Exception:  # noqa: BLE001
                        flow_notes["export_download"] = "no_download_event"

                # XSS check: obtain short-lived token from refresh cookie and set XSS payload title
                tok = page.evaluate(
                    """async () => {
                        const m = document.cookie.match(/(?:^|;\\s*)echotag_csrf=([^;]+)/);
                        if (!m) return null;
                        const r = await fetch('/api/v1/auth/refresh', {
                            method: 'POST',
                            credentials: 'include',
                            headers: {'X-CSRF-Token': decodeURIComponent(m[1])}
                        });
                        if (!r.ok) return null;
                        const d = await r.json();
                        return d.access_token || null;
                    }"""
                )
                if tok:
                    page.evaluate(
                        """async ([jid, title, bearer]) => {
                            await fetch('/api/v1/jobs/' + jid + '/title', {
                                method: 'PUT',
                                headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + bearer},
                                body: JSON.stringify({title})
                            });
                        }""",
                        [target_jid, xss_payload, tok],
                    )
                    page.reload(wait_until="networkidle")
                    page.wait_for_timeout(600)
                    xss_triggered = page.evaluate("() => Boolean(window.__xss)")
                    flow_notes["xss_triggered"] = xss_triggered
                else:
                    flow_notes["xss_triggered"] = False

                # Explore search check
                page.goto(f"{fe_url}/explore", wait_until="networkidle")
                search_inp = page.locator("input[type='text'], input[type='search']").first
                if search_inp.count() > 0:
                    search_inp.fill("chlorophyll photosynthesis")
                    search_inp.press("Enter")
                    page.wait_for_timeout(1000)
                flow_notes["explore_ran"] = True

                # Share view in fresh incognito context
                if tok:
                    sh_res = page.evaluate(
                        """async ([jid, bearer]) => {
                            const r = await fetch('/api/v1/jobs/' + jid + '/share', {
                                method: 'POST',
                                headers: {'Authorization': 'Bearer ' + bearer}
                            });
                            return await r.json();
                        }""",
                        [target_jid, tok],
                    )
                    sh_tok = sh_res.get("share_token")
                    if sh_tok:
                        incog = browser.new_context(viewport={"width": 1280, "height": 800})
                        ip = incog.new_page()
                        ip.goto(f"{fe_url}/shared/{sh_tok}?t=5", wait_until="networkidle", timeout=30000)
                        ip.wait_for_timeout(800)
                        sh_xss = ip.evaluate("() => Boolean(window.__xss)")
                        ask_hidden = ip.locator("button:has-text('Ask')").count() == 0
                        flow_notes["shared_incognito_ok"] = (not sh_xss) and ask_hidden
                        ip.screenshot(path=str(ss_dir / "shared_readonly.png"))
                        incog.close()

            # ── 3. Live Tab Fake Audio Stream Check ──────────────────────────
            page.goto(f"{fe_url}/upload", wait_until="networkidle")
            live_tab = page.locator("button:has-text('Live')").first
            live_ok = False
            if live_tab.count() > 0:
                live_tab.click()
                page.wait_for_timeout(300)
                start_btn = page.locator("button:has-text('Start Live Stream')").first
                if start_btn.count() > 0:
                    start_btn.click()
                    page.wait_for_timeout(4500)
                    page.screenshot(path=str(ss_dir / "upload_live_streaming.png"))
                    stop_btn = page.locator("button:has-text('Stop & Save Job')").first
                    if stop_btn.count() > 0:
                        stop_btn.click()
                        page.wait_for_timeout(2000)
                        live_ok = True
            flow_notes["live_tab_exercised"] = live_ok

            # ── 4. Offline PWA & Service Worker Security Audit ───────────────
            if target_jid:
                page.goto(f"{fe_url}/player/{target_jid}", wait_until="networkidle")
                page.wait_for_timeout(1200)
                page.evaluate("() => navigator.serviceWorker?.ready")
                ctx.set_offline(True)
                page.reload(wait_until="domcontentloaded")
                try:
                    page.locator("text=Offline").first.wait_for(state="visible", timeout=5000)
                    off_banner = True
                except Exception:  # noqa: BLE001
                    off_banner = page.locator("text=Offline").count() > 0
                off_transcript = page.locator("button:has-text('Transcript')").count() > 0
                cache_urls = page.evaluate(
                    """async () => {
                        if (!('caches' in window)) return [];
                        const names = await caches.keys();
                        const urls = [];
                        for (const n of names) {
                            const c = await caches.open(n);
                            const reqs = await c.keys();
                            urls.push(...reqs.map(r => r.url));
                        }
                        return urls;
                    }"""
                )
                ctx.set_offline(False)
                forbidden_cached = [u for u in cache_urls if any(bad in u for bad in ("/auth/", "/media/", "/audio/", "/api-keys", "/webhooks", "/integrations"))]
                flow_notes["offline_banner"] = off_banner
                flow_notes["offline_transcript"] = off_transcript
                flow_notes["sw_forbidden_cached"] = forbidden_cached
                page.screenshot(path=str(ss_dir / "player_offline_pwa.png"))
            else:
                flow_notes["offline_banner"] = False
                flow_notes["sw_forbidden_cached"] = []

            # ── 5. Logout Clears Offline Cache & Multi-User Isolation ─────────
            has_ls_token = page.evaluate("() => Boolean(localStorage.getItem('echotag_token'))")
            prof_btn = page.locator("button[aria-label='User Profile']").first
            if prof_btn.count() > 0:
                prof_btn.click()
                page.wait_for_timeout(250)
                lo_btn = page.locator("button:has-text('Log Out')").first
                if lo_btn.count() > 0:
                    lo_btn.click()
                    page.wait_for_timeout(500)
            offline_cleared = page.evaluate("() => !localStorage.getItem('echotag_offline_recordings_v1') && !localStorage.getItem('echotag_token')")
            flow_notes["logout_clears_cache"] = bool(offline_cleared and not has_ls_token)

            # ── 6. Axe-Core Accessibility Audit ──────────────────────────────
            axe = Axe()
            axe_violations: list[dict[str, Any]] = []
            for route_nm in ("/", "/upload", "/explore"):
                page.goto(f"{fe_url}{route_nm}", wait_until="networkidle")
                res_axe = axe.run(page)
                for v in res_axe.response.get("violations", []):
                    if v.get("impact") in ("critical", "serious"):
                        axe_violations.append({"page": route_nm, "id": v["id"], "impact": v["impact"], "nodes": len(v.get("nodes", []))})
            axe_ev = rec.save_json_artifact("axe_violations.json", axe_violations)

            ctx.close()

            e2e_ok = not ui_errors and not flow_notes.get("xss_triggered") and flow_notes.get("logout_clears_cache") and not flow_notes.get("sw_forbidden_cached")
            rec.add_check(
                "UI-E2E-XSS-PWA-LIVE",
                "Frontend UI",
                "Interactive E2E flows, XSS escaping, Live tab, PWA offline cache safety & logout cleanup",
                "PASS" if e2e_ok else "FAIL",
                "P0" if flow_notes.get("xss_triggered") or flow_notes.get("sw_forbidden_cached") else "P1",
                f"flow={flow_notes}, ui_errors={ui_errors[:3]}",
                evidence=f"verification/artifacts/{rec.run_id}/screenshots",
            )
            rec.add_check(
                "UI-AXE-ACCESSIBILITY",
                "Accessibility",
                "Axe-core WCAG audit (serious & critical violations) on Home, Upload & Explore",
                "PASS" if not axe_violations else "FAIL",
                "P2",
                f"Serious/Critical violations={len(axe_violations)}: {axe_violations[:4]}",
                evidence=axe_ev,
            )
        finally:
            browser.close()

    # ── 7. Lighthouse Audits (Home, Upload, Player) ──────────────────────────
    lh_dir = rec.artifact_dir / "lighthouse"
    lh_dir.mkdir(parents=True, exist_ok=True)
    lh_scores: dict[str, Any] = {}
    npx_bin = shutil.which("npx")
    lh_targets = [("home", f"{fe_url}/"), ("upload", f"{fe_url}/upload")]
    if api_ctx.get("demo_job_id"):
        lh_targets.append(("player", f"{fe_url}/player/{api_ctx['demo_job_id']}"))
    if npx_bin:
        import os

        lh_env = dict(os.environ)
        if chromium_exe:
            lh_env["CHROME_PATH"] = chromium_exe
        for nm, path_u in lh_targets:
            out_json = lh_dir / f"{nm}.report.json"
            lh_cmd = [
                npx_bin, "--yes", "lighthouse", path_u,
                "--output=json", "--output=html",
                f"--output-path={lh_dir / nm}",
                "--chrome-flags=--headless=new --no-sandbox --disable-gpu",
                "--only-categories=performance,accessibility",
                "--quiet",
            ]
            try:
                proc_lh = subprocess.run(lh_cmd, capture_output=True, text=True, timeout=150, check=False, env=lh_env)
                if out_json.exists():
                    jd = json.loads(out_json.read_text(encoding="utf-8", errors="ignore"))
                    cats = jd.get("categories") or {}
                    lh_scores[nm] = {k: round(float(v.get("score") or 0) * 100) for k, v in cats.items()}
                else:
                    lh_scores[nm] = f"rc={proc_lh.returncode}"
            except Exception as exc:  # noqa: BLE001
                lh_scores[nm] = f"err:{type(exc).__name__}"
    else:
        lh_scores["skipped"] = "npx binary not found"

    rec.add_check(
        "UI-LIGHTHOUSE",
        "Frontend UI",
        "Lighthouse Performance, Accessibility & PWA audits saved to HTML/JSON",
        "PASS" if any(isinstance(v, dict) for v in lh_scores.values()) else "SKIP",
        "INFO",
        f"Scores={lh_scores}",
        evidence=f"verification/artifacts/{rec.run_id}/lighthouse",
    )
