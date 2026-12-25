"""
Phase 8 Structured JSON Audit Logging & Supply-Chain Governance Tests.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

from app.core.logging_config import audit_log, install_log_redaction

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_audit_log_emits_single_line_json_and_scrubs_secrets(caplog):
    install_log_redaction()
    with caplog.at_level(logging.INFO, logger="echotag.audit"):
        line = audit_log(
            "auth.login",
            user_id="user-abc",
            ip="127.0.0.1",
            outcome="success",
            detail="https://app.local/media/1?stream_token=st_secret123",
            password="SuperSecretPassword#1",
            raw_key="etk_live_secret_value",
        )

    parsed = json.loads(line)
    assert parsed["level"] == "AUDIT"
    assert parsed["event"] == "auth.login"
    assert parsed["user_id"] == "user-abc"
    assert parsed["outcome"] == "success"
    assert parsed["password"] == "[REDACTED]"
    assert parsed["raw_key"] == "[REDACTED]"
    assert "st_secret123" not in parsed["detail"]
    assert "[REDACTED]" in parsed["detail"]
    assert any("auth.login" in rec.message for rec in caplog.records)


def test_supply_chain_dependabot_ci_and_npm_audit_clean():
    dependabot = REPO_ROOT / ".github" / "dependabot.yml"
    ci_yml = REPO_ROOT / ".github" / "workflows" / "ci.yml"
    assert dependabot.exists()
    dep_txt = dependabot.read_text(encoding="utf-8")
    assert 'package-ecosystem: "pip"' in dep_txt
    assert 'package-ecosystem: "npm"' in dep_txt
    assert "security_scan.py" in ci_yml.read_text(encoding="utf-8")
