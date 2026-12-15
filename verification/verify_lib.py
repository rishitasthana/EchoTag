"""
EchoTag QA & Security Verification Shared Library.

Manages structured check recording, artifact persistence, secret redaction,
execution timeouts, `verification/results.json`, and `verification/REPORT.md`.
"""
from __future__ import annotations

import json
import re
import time
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
VERIFY_DIR = ROOT_DIR / "verification"
FIXTURES_DIR = VERIFY_DIR / "fixtures"
ARTIFACTS_BASE_DIR = VERIFY_DIR / "artifacts"

# Patterns that must never appear in logs, artifacts, or REPORT.md
_SECRET_PATTERNS = [
    (re.compile(r"(Bearer\s+)[A-Za-z0-9\-_\.]{16,}", re.IGNORECASE), r"\1[REDACTED_JWT]"),
    (re.compile(r"\b(etk_)[A-Za-z0-9\-_]{8,}"), r"\1[REDACTED_API_KEY]"),
    (re.compile(r"\b(whsec_)[A-Za-z0-9\-_]{8,}"), r"\1[REDACTED_WEBHOOK_SECRET]"),
    (re.compile(r"\b(secret_[A-Za-z0-9\-_]{8,})"), "[REDACTED_NOTION_TOKEN]"),
    (re.compile(r"\b(AIza[0-9A-Za-z\-_]{20,})"), "[REDACTED_GEMINI_KEY]"),
    (re.compile(r"\b(sk-[A-Za-z0-9\-_]{20,})"), "[REDACTED_OPENAI_KEY]"),
    (re.compile(r"\b(hf_[A-Za-z0-9]{16,})"), "[REDACTED_HF_TOKEN]"),
    (re.compile(r"([?&](?:token|api_key)=)[^&\s\"']+"), r"\1[REDACTED_TOKEN]"),
]


def redact_secrets(text: Any) -> str:
    """Redact credentials, JWTs, API keys, and tokens from any stringifiable text."""
    s = str(text or "")
    for pat, repl in _SECRET_PATTERNS:
        s = pat.sub(repl, s)
    return s


@dataclass
class CheckResult:
    id: str
    area: str
    title: str
    status: str  # PASS | FAIL | SKIP | BLOCKED
    severity: str  # P0 | P1 | P2 | INFO
    detail: str
    duration_s: float = 0.0
    evidence: str = ""
    repro: str = ""
    flaky: bool = False
    metrics: dict[str, Any] = field(default_factory=dict)


class VerifyRecorder:
    """Collects checks, saves sanitized artifact files, and builds REPORT.md + results.json."""

    def __init__(self, mode: str, run_id: str | None = None) -> None:
        self.mode = mode
        self.run_id = run_id or datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        self.artifact_dir = ARTIFACTS_BASE_DIR / self.run_id
        self.artifact_dir.mkdir(parents=True, exist_ok=True)
        (self.artifact_dir / "screenshots").mkdir(parents=True, exist_ok=True)
        self.started_at = datetime.now(UTC).isoformat()
        self.t0 = time.perf_counter()
        self.checks: list[CheckResult] = []
        self.claims_vs_reality: list[dict[str, str]] = []
        self.quality_metrics: list[dict[str, Any]] = []
        self.needs_human: list[str] = []
        self.decisions_needed: list[str] = []
        self.extra_notes: dict[str, Any] = {}

    def save_artifact(self, rel_path: str, content: str | bytes, *, binary: bool = False) -> str:
        """Persist sanitized evidence under `verification/artifacts/<run_id>/<rel_path>`."""
        target = (self.artifact_dir / rel_path).resolve()
        target.parent.mkdir(parents=True, exist_ok=True)
        if binary:
            assert isinstance(content, (bytes, bytearray))
            target.write_bytes(bytes(content))
        else:
            clean = redact_secrets(content)
            target.write_text(clean, encoding="utf-8", errors="replace")
        return str(target.relative_to(ROOT_DIR)).replace("\\", "/")

    def save_json_artifact(self, rel_path: str, data: Any) -> str:
        raw = json.dumps(data, indent=2, default=str)
        return self.save_artifact(rel_path, raw, binary=False)

    def add_check(
        self,
        check_id: str,
        area: str,
        title: str,
        status: str,
        severity: str,
        detail: str,
        *,
        duration_s: float = 0.0,
        evidence: str = "",
        repro: str = "",
        flaky: bool = False,
        metrics: dict[str, Any] | None = None,
    ) -> CheckResult:
        res = CheckResult(
            id=check_id,
            area=area,
            title=title,
            status=status,
            severity=severity,
            detail=redact_secrets(detail),
            duration_s=round(duration_s, 3),
            evidence=evidence,
            repro=redact_secrets(repro),
            flaky=flaky,
            metrics=metrics or {},
        )
        self.checks.append(res)
        tag = f"[{res.status}]"
        if res.status == "FAIL":
            tag = f"[{res.status}/{res.severity}]"
        print(f"  {tag:12s} {res.id}: {res.title} — {res.detail[:140]}")
        return res

    def add_claim(self, claim: str, reality: str, status: str) -> None:
        self.claims_vs_reality.append({
            "claim": redact_secrets(claim),
            "reality": redact_secrets(reality),
            "status": status,
        })

    def add_quality(self, metric: str, value: str, target_or_unit: str, caveat: str) -> None:
        self.quality_metrics.append({
            "metric": metric,
            "value": value,
            "unit": target_or_unit,
            "caveat": caveat,
        })

    def summary_counts(self) -> dict[str, int]:
        counts = {"PASS": 0, "FAIL": 0, "SKIP": 0, "BLOCKED": 0, "P0": 0, "P1": 0, "P2": 0}
        for c in self.checks:
            counts[c.status] = counts.get(c.status, 0) + 1
            if c.status == "FAIL" and c.severity in ("P0", "P1", "P2"):
                counts[c.severity] += 1
        return counts

    def verdict(self) -> str:
        counts = self.summary_counts()
        if counts["P0"] > 0 or counts["P1"] > 0 or counts["BLOCKED"] > 0:
            return "NOT READY"
        if counts["P2"] > 0 or counts["SKIP"] > 0:
            return "READY WITH KNOWN ISSUES"
        return "READY"

    def write_outputs(self) -> tuple[Path, Path]:
        elapsed = round(time.perf_counter() - self.t0, 2)
        counts = self.summary_counts()
        verdict = self.verdict()

        json_payload = {
            "run_id": self.run_id,
            "mode": self.mode,
            "started_at": self.started_at,
            "finished_at": datetime.now(UTC).isoformat(),
            "elapsed_s": elapsed,
            "verdict": verdict,
            "counts": counts,
            "claims_vs_reality": self.claims_vs_reality,
            "quality_metrics": self.quality_metrics,
            "needs_human": self.needs_human,
            "decisions_needed": self.decisions_needed,
            "extra_notes": self.extra_notes,
            "checks": [asdict(c) for c in self.checks],
        }
        results_json_path = VERIFY_DIR / "results.json"
        results_json_path.write_text(
            redact_secrets(json.dumps(json_payload, indent=2, default=str)),
            encoding="utf-8",
        )

        # Build human-readable REPORT.md
        defects = [c for c in self.checks if c.status == "FAIL"]
        sev_rank = {"P0": 0, "P1": 1, "P2": 2, "INFO": 3}
        defects.sort(key=lambda c: sev_rank.get(c.severity, 9))

        lines = [
            f"# EchoTag QA & Security Verification Report ({self.run_id})",
            "",
            f"- **Mode**: `{self.mode}`",
            f"- **Started**: `{self.started_at}` | **Elapsed**: `{elapsed}s`",
            f"- **Overall Verdict**: **{verdict}**",
            (
                f"- **Counts**: `{counts['PASS']} PASS` | `{counts['FAIL']} FAIL` "
                f"(`P0={counts['P0']}`, `P1={counts['P1']}`, `P2={counts['P2']}`) | "
                f"`{counts['SKIP']} SKIP` | `{counts['BLOCKED']} BLOCKED`"
            ),
            "",
            "## Executive Summary & Top Defects",
            "",
        ]
        if not defects:
            lines.append("No failing checks recorded in this run.")
        else:
            for i, d in enumerate(defects[:10], 1):
                lines.append(f"### {i}. [{d.severity}] `{d.id}` — {d.title}")
                lines.append(f"- **Detail**: {d.detail}")
                if d.repro:
                    lines.append(f"- **Reproduction**: `{d.repro}`")
                if d.evidence:
                    lines.append(f"- **Evidence**: `{d.evidence}`")
                lines.append("")

        lines.extend([
            "## All Verification Checks",
            "",
            "| ID | Area | Check | Status | Severity | Evidence | Detail |",
            "|---|---|---|---|---|---|---|",
        ])
        for c in self.checks:
            ev_cell = f"`{c.evidence}`" if c.evidence else "-"
            detail_clean = c.detail.replace("\n", " ").replace("|", "/")[:180]
            lines.append(
                f"| `{c.id}` | {c.area} | {c.title} | **{c.status}** | `{c.severity}` | {ev_cell} | {detail_clean} |"
            )

        if self.claims_vs_reality:
            lines.extend([
                "",
                "## Claims vs Reality",
                "",
                "| Phase 10 Summary Claim | Measured Reality | Status |",
                "|---|---|---|",
            ])
            for item in self.claims_vs_reality:
                cl = item["claim"].replace("\n", " ").replace("|", "/")
                rl = item["reality"].replace("\n", " ").replace("|", "/")
                lines.append(f"| {cl} | {rl} | **{item['status']}** |")

        if self.quality_metrics:
            lines.extend([
                "",
                "## Quality Measurements",
                "",
                "| Metric | Measured Value | Unit / Target | Caveats |",
                "|---|---|---|---|",
            ])
            for m in self.quality_metrics:
                lines.append(f"| {m['metric']} | `{m['value']}` | {m['unit']} | {m['caveat']} |")

        if self.needs_human:
            lines.extend(["", "## Needs a Human"])
            for item in self.needs_human:
                lines.append(f"- {item}")

        if self.decisions_needed:
            lines.extend(["", "## Decisions Needed"])
            for item in self.decisions_needed:
                lines.append(f"- {item}")

        report_path = VERIFY_DIR / "REPORT.md"
        report_path.write_text(redact_secrets("\n".join(lines) + "\n"), encoding="utf-8")
        return report_path, results_json_path
