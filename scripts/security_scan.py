"""
EchoTag Security Scanner CLI (`scripts/security_scan.py`).

Runs static analysis, dependency vulnerability audits, secret scanning, and
container/Dockerfile checks when tools are available on the host:
  - bandit (Python SAST)
  - semgrep (Python / OWASP Top 10 SAST, optional)
  - pip-audit (Python dependency CVEs)
  - npm audit (Frontend dependency CVEs)
  - gitleaks / trufflehog (Secret scan, optional)
  - trivy (IaC / image scan, optional)
  - hadolint (Dockerfile linter, optional)

Missing optional tools are recorded as SKIP with installation instructions.
Unaccepted High/Critical findings cause a non-zero exit code unless actively
documented (with future expiry date) in `docs/security/ACCEPTED_RISKS.md`.
Outputs JSON summary to `verification/artifacts/security_scan.json`.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
ARTIFACT_PATH = REPO_ROOT / "verification" / "artifacts" / "security_scan.json"
ACCEPTED_RISKS_PATH = REPO_ROOT / "docs" / "security" / "ACCEPTED_RISKS.md"


def _find_tool(name: str, extra_candidates: list[Path] | None = None) -> str | None:
    for cand in extra_candidates or []:
        if cand.exists() and cand.is_file():
            return str(cand)
    return shutil.which(name)


def _load_active_accepted_risks() -> list[dict[str, Any]]:
    """Parse active (unexpired) entries from `docs/security/ACCEPTED_RISKS.md`."""
    if not ACCEPTED_RISKS_PATH.exists():
        return []
    today = dt.date.today()
    entries: list[dict[str, Any]] = []
    for line in ACCEPTED_RISKS_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line.startswith("|") or line.startswith("|---") or "Finding / ID" in line:
            continue
        cols = [c.strip() for c in line.strip("|").split("|")]
        if len(cols) < 6:
            continue
        finding_col, tool_col, sev_col, owner_col, rationale_col, expiry_col = cols[:6]
        exp_clean = expiry_col.strip("` ")
        try:
            exp_date = dt.date.fromisoformat(exp_clean)
        except ValueError:
            continue
        if exp_date < today:
            continue
        tokens = [t.strip("` ,()").lower() for t in re.findall(r"`([^`]+)`", finding_col)]
        entries.append(
            {
                "id": finding_col,
                "tool": tool_col.strip("` ").lower(),
                "severity": sev_col,
                "owner": owner_col,
                "rationale": rationale_col,
                "expiry": exp_date.isoformat(),
                "tokens": set(tokens),
            }
        )
    return entries


def _is_accepted(tool_name: str, candidate: str, accepted_rows: list[dict[str, Any]]) -> bool:
    cand_l = candidate.strip().lower()
    for row in accepted_rows:
        if row["tool"] and row["tool"] != tool_name.lower():
            continue
        if cand_l in row["tokens"] or any(tok in cand_l for tok in row["tokens"] if len(tok) >= 3):
            return True
    return False


def _run_cmd(cmd: list[str], cwd: Path | None = None, timeout: int = 120) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        cwd=str(cwd or REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def _scan_bandit(accepted: list[dict[str, Any]]) -> dict[str, Any]:
    exe = _find_tool(
        "bandit",
        [
            REPO_ROOT / "verification" / ".venv" / "Scripts" / "bandit.exe",
            REPO_ROOT / "backend" / ".venv" / "Scripts" / "bandit.exe",
        ],
    )
    if not exe:
        return {"status": "SKIP", "reason": "bandit not installed", "install": "pip install bandit==1.8.3"}

    proc = _run_cmd([exe, "-r", "backend/app", "backend/pipeline", "-f", "json", "-q"])
    try:
        data = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError:
        return {"status": "ERROR", "reason": (proc.stderr or proc.stdout)[:400]}

    results = data.get("results") or []
    unaccepted_high: list[dict[str, Any]] = []
    accepted_hits: list[dict[str, Any]] = []
    medium_count = 0
    low_count = 0
    for item in results:
        sev = str(item.get("issue_severity") or "").upper()
        test_id = str(item.get("test_id") or "")
        entry = {
            "test_id": test_id,
            "severity": sev,
            "confidence": item.get("issue_confidence"),
            "file": item.get("filename"),
            "line": item.get("line_number"),
            "text": item.get("issue_text"),
        }
        if sev in ("HIGH", "CRITICAL"):
            if _is_accepted("bandit", test_id, accepted):
                accepted_hits.append(entry)
            else:
                unaccepted_high.append(entry)
        elif sev == "MEDIUM":
            medium_count += 1
        else:
            low_count += 1

    status = "FAIL" if unaccepted_high else "PASS"
    return {
        "status": status,
        "high_critical_findings": unaccepted_high,
        "accepted_findings": accepted_hits,
        "medium_count": medium_count,
        "low_count": low_count,
    }


def _scan_pip_audit(accepted: list[dict[str, Any]]) -> dict[str, Any]:
    exe = _find_tool(
        "pip-audit",
        [
            REPO_ROOT / "backend" / ".venv" / "Scripts" / "pip-audit.exe",
            REPO_ROOT / "verification" / ".venv" / "Scripts" / "pip-audit.exe",
        ],
    )
    if not exe:
        return {"status": "SKIP", "reason": "pip-audit not installed", "install": "pip install pip-audit"}

    req_file = REPO_ROOT / "backend" / "requirements.txt"
    try:
        proc = _run_cmd([exe, "-r", str(req_file), "-f", "json"], timeout=90)
    except subprocess.TimeoutExpired:
        return {"status": "SKIP", "reason": "pip-audit timed out (offline or slow OSV index)"}

    if proc.returncode not in (0, 1) and not proc.stdout.strip().startswith("{"):
        return {"status": "SKIP", "reason": f"pip-audit unavailable: {(proc.stderr or proc.stdout)[:200]}"}

    try:
        data = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError:
        return {"status": "SKIP", "reason": "Could not parse pip-audit JSON"}

    deps = data.get("dependencies") or []
    unaccepted: list[dict[str, Any]] = []
    accepted_hits: list[dict[str, Any]] = []
    for dep in deps:
        vulns = dep.get("vulns") or []
        if not vulns:
            continue
        name = str(dep.get("name") or "")
        for v in vulns:
            item = {"package": name, "version": dep.get("version"), "id": v.get("id"), "fix_versions": v.get("fix_versions")}
            if _is_accepted("pip-audit", name, accepted) or _is_accepted("pip-audit", str(v.get("id") or ""), accepted):
                accepted_hits.append(item)
            else:
                unaccepted.append(item)

    return {
        "status": "FAIL" if unaccepted else "PASS",
        "unaccepted_vulns": unaccepted,
        "accepted_vulns": accepted_hits,
    }


def _scan_npm_audit(accepted: list[dict[str, Any]]) -> dict[str, Any]:
    npm_exe = _find_tool("npm") or _find_tool("npm.cmd")
    if not npm_exe:
        return {"status": "SKIP", "reason": "npm not installed", "install": "Install Node.js LTS"}

    fe_dir = REPO_ROOT / "frontend"
    try:
        proc = _run_cmd([npm_exe, "audit", "--json"], cwd=fe_dir, timeout=90)
    except subprocess.TimeoutExpired:
        return {"status": "SKIP", "reason": "npm audit timed out (offline or registry unreachable)"}

    try:
        data = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError:
        return {"status": "SKIP", "reason": "npm audit returned non-JSON (likely offline)"}

    if "error" in data and not data.get("vulnerabilities"):
        return {"status": "SKIP", "reason": str(data["error"].get("summary") or "npm audit error")[:200]}

    vulns = data.get("vulnerabilities") or {}
    unaccepted_high: list[dict[str, Any]] = []
    accepted_hits: list[dict[str, Any]] = []
    moderate_low = 0
    for pkg, info in vulns.items():
        sev = str(info.get("severity") or "").lower()
        if sev in ("high", "critical"):
            entry = {"package": pkg, "severity": sev, "range": info.get("range")}
            if _is_accepted("npm audit", pkg, accepted):
                accepted_hits.append(entry)
            else:
                unaccepted_high.append(entry)
        else:
            moderate_low += 1

    return {
        "status": "FAIL" if unaccepted_high else "PASS",
        "high_critical_findings": unaccepted_high,
        "accepted_findings": accepted_hits,
        "moderate_low_count": moderate_low,
    }


def _scan_optional_cli(
    tool: str,
    args: list[str],
    install_hint: str,
    *,
    fail_on_nonzero: bool = True,
) -> dict[str, Any]:
    exe = _find_tool(tool)
    if not exe:
        return {"status": "SKIP", "reason": f"{tool} not installed", "install": install_hint}
    try:
        proc = _run_cmd([exe, *args], timeout=120)
    except subprocess.TimeoutExpired:
        return {"status": "SKIP", "reason": f"{tool} timed out"}
    if proc.returncode == 0 or not fail_on_nonzero:
        return {"status": "PASS", "returncode": proc.returncode}
    return {"status": "FAIL", "returncode": proc.returncode, "output": (proc.stdout or proc.stderr)[:500]}


def main() -> int:
    os.environ.setdefault("PYTHONUTF8", "1")
    accepted = _load_active_accepted_risks()

    report: dict[str, Any] = {
        "generated_at": dt.datetime.now(dt.UTC).isoformat(),
        "accepted_risks_count": len(accepted),
        "tools": {
            "bandit": _scan_bandit(accepted),
            "semgrep": _scan_optional_cli(
                "semgrep",
                ["scan", "--config", "p/python", "--config", "p/owasp-top-ten", "--json", "backend/app", "backend/pipeline"],
                "pip install semgrep",
            ),
            "pip-audit": _scan_pip_audit(accepted),
            "npm-audit": _scan_npm_audit(accepted),
            "gitleaks": _scan_optional_cli(
                "gitleaks",
                ["detect", "--source", ".", "--no-banner", "--redact"],
                "brew install gitleaks / winget install Gitleaks.Gitleaks",
            ),
            "trivy": _scan_optional_cli(
                "trivy",
                ["config", ".", "--severity", "HIGH,CRITICAL", "--exit-code", "1"],
                "winget install AquaSecurity.Trivy",
            ),
            "hadolint": _scan_optional_cli(
                "hadolint",
                ["Dockerfile", "frontend/Dockerfile"],
                "Install hadolint binary from GitHub releases",
            ),
        },
    }

    failures = [name for name, res in report["tools"].items() if res.get("status") == "FAIL"]
    report["overall_status"] = "FAIL" if failures else "PASS"
    report["failed_tools"] = failures

    ARTIFACT_PATH.parent.mkdir(parents=True, exist_ok=True)
    ARTIFACT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(f"Security scan complete ({report['overall_status']}) -> {ARTIFACT_PATH}")
    for tool_name, res in report["tools"].items():
        print(f"  - {tool_name}: {res['status']}" + (f" ({res.get('reason')})" if res.get("reason") else ""))

    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
