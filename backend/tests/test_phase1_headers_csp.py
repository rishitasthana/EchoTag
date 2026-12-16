"""
Phase 1 Headers, CSP, CORS & Self-Hosted Fonts Tests (Test-First).
"""
from __future__ import annotations

import os
from pathlib import Path

from fastapi.testclient import TestClient

os.environ.setdefault("MONGO_URI", "mongodb://localhost:27017")
os.environ.setdefault("MONGO_DB_NAME", "echotag")

from app.core.config import settings
from app.main import app

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_strict_csp_permissions_cors_and_hsts_headers(monkeypatch):
    with TestClient(app) as client:
        r = client.get("/health")
        assert r.status_code == 200
        csp = r.headers.get("content-security-policy", "")
        assert "default-src 'self'" in csp
        assert "script-src 'self'" in csp
        assert "style-src 'self'" in csp
        assert "'unsafe-inline'" not in csp
        assert "fonts.googleapis.com" not in csp
        assert "fonts.gstatic.com" not in csp
        assert "frame-ancestors 'none'" in csp

        assert r.headers.get("x-content-type-options") == "nosniff"
        assert r.headers.get("x-frame-options") == "DENY"
        assert r.headers.get("cross-origin-opener-policy") == "same-origin"
        assert r.headers.get("cross-origin-resource-policy") == "same-origin"
        perm = r.headers.get("permissions-policy", "")
        assert "microphone=(self)" in perm
        assert "camera=()" in perm

        # Production enables HSTS
        monkeypatch.setattr(settings, "ENVIRONMENT", "production")
        r_prod = client.get("/health")
        assert "max-age=" in r_prod.headers.get("strict-transport-security", "")

        # CORS: allowed origin passes; attacker origin blocked
        r_ok = client.get("/health", headers={"Origin": settings.CORS_ORIGINS[0]})
        assert r_ok.headers.get("access-control-allow-origin") == settings.CORS_ORIGINS[0]

        r_evil = client.get("/health", headers={"Origin": "https://evil-attacker.example"})
        assert "access-control-allow-origin" not in {k.lower() for k in r_evil.headers}


def test_fonts_self_hosted_and_nginx_csp_hardened():
    index_html = (REPO_ROOT / "frontend" / "index.html").read_text(encoding="utf-8")
    styles_css = (REPO_ROOT / "frontend" / "src" / "styles" / "index.css").read_text(encoding="utf-8")
    nginx_conf = (REPO_ROOT / "frontend" / "nginx.conf").read_text(encoding="utf-8")

    for forbidden in ("fonts.googleapis.com", "fonts.gstatic.com", "cdn.jsdelivr.net"):
        assert forbidden not in index_html
        assert forbidden not in styles_css

    fonts_dir = REPO_ROOT / "frontend" / "public" / "fonts"
    assert fonts_dir.is_dir()
    woff2_files = {p.name for p in fonts_dir.glob("*.woff2")}
    assert any("manrope" in f.lower() for f in woff2_files)
    assert any("jakarta" in f.lower() for f in woff2_files)
    assert any("jetbrains" in f.lower() for f in woff2_files)
    assert any("material-symbols" in f.lower() for f in woff2_files)

    assert "Content-Security-Policy" in nginx_conf
    assert "'unsafe-inline'" not in nginx_conf
    assert "Permissions-Policy" in nginx_conf
    assert "microphone=(self)" in nginx_conf
    assert "Cross-Origin-Opener-Policy" in nginx_conf
