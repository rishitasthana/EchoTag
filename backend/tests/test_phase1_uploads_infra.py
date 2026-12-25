"""
Phase 1 Uploads, Sandboxed Subprocesses & Infrastructure Hardening Tests (Test-First).
"""
from __future__ import annotations

import io
import os
import subprocess
import uuid
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest
import yaml
from fastapi import HTTPException

os.environ.setdefault("MONGO_URI", "mongodb://localhost:27017")
os.environ.setdefault("MONGO_DB_NAME", "echotag")

from app.core.config import settings
from app.core.rate_limit import _buckets
from app.main import app
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_magic_bytes_rejects_spoofed_media_and_random_filename(tmp_path, monkeypatch):
    from app.core.storage import save_upload, validate_media_magic_bytes

    monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path)

    # Disguised HTML/script or PE binary masquerading as .mp3 fails magic-byte verification
    bad_html = tmp_path / "evil.mp3"
    bad_html.write_bytes(b"<!doctype html><script>alert(1)</script>")
    with pytest.raises(HTTPException) as exc1:
        validate_media_magic_bytes(bad_html)
    assert exc1.value.status_code == 415

    bad_exe = tmp_path / "payload.wav"
    bad_exe.write_bytes(b"MZ\x90\x00\x03\x00\x00\x00" + b"\x00" * 32)
    with pytest.raises(HTTPException) as exc2:
        validate_media_magic_bytes(bad_exe)
    assert exc2.value.status_code == 415

    # Valid RIFF/WAVE magic header passes
    ok_wav = tmp_path / "ok.wav"
    ok_wav.write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00" + b"\x00" * 16)
    validate_media_magic_bytes(ok_wav)

    # save_upload stores under randomized server-side filename, never raw user filename
    import asyncio

    from starlette.datastructures import UploadFile as StarletteUpload

    upload = StarletteUpload(
        filename="../../etc/passwd;evil.mp3",
        file=io.BytesIO(b"ID3\x03\x00\x00\x00\x00\x00\x10" + b"\xff\xfb" * 32),
    )
    saved_path, _digest = asyncio.run(save_upload(upload, "job-rand-1"))
    assert saved_path.parent == (tmp_path / "job-rand-1").resolve()
    assert "passwd" not in saved_path.name
    assert saved_path.name.startswith("media_")
    assert saved_path.suffix == ".mp3"


def test_archive_bomb_and_zip_slip_rejected(tmp_path):
    from app.core.storage import validate_archive_safety

    slip_zip = tmp_path / "slip.zip"
    with zipfile.ZipFile(slip_zip, "w") as zf:
        zf.writestr("../../evil.txt", "pwn")
    with pytest.raises(HTTPException) as exc_slip:
        validate_archive_safety(slip_zip)
    assert exc_slip.value.status_code in (400, 415, 422)

    many_zip = tmp_path / "many.zip"
    with zipfile.ZipFile(many_zip, "w") as zf:
        for i in range(60):
            zf.writestr(f"f_{i}.txt", "ok")
    with pytest.raises(HTTPException) as exc_many:
        validate_archive_safety(many_zip, max_entries=50)
    assert exc_many.value.status_code == 413


def test_per_user_upload_quota_and_ffmpeg_subprocess_limits(monkeypatch, tmp_path):
    _buckets.clear()
    monkeypatch.setattr(settings, "AUTH_RATE_LIMIT_PER_MIN", 100)
    monkeypatch.setattr(settings, "USER_MAX_JOBS_PER_DAY", 1)

    with TestClient(app) as client:
        email = f"quota_{uuid.uuid4().hex[:6]}@echotag.test"
        s = client.post(
            "/api/v1/auth/signup",
            json={"name": "Quota User", "email": email, "password": "QuotaStrongPass#2026"},
        )
        assert s.status_code == 201
        tok = s.json()["access_token"]
        hdr = {"Authorization": f"Bearer {tok}"}

        # Pre-seed 1 job today for this user in MongoDB -> next upload/import hits 429 quota
        from app.models.job import _new_job_doc
        from pymongo import MongoClient

        sync_cli = MongoClient(settings.MONGO_URI)
        try:
            doc = _new_job_doc(f"q-{uuid.uuid4().hex[:8]}", "q.wav", "original.wav", user_id=s.json()["user"]["user_id"])
            sync_cli[settings.MONGO_DB_NAME]["jobs"].insert_one(doc)
        finally:
            sync_cli.close()

        r_over = client.post(
            "/api/v1/import-url",
            headers=hdr,
            json={"url": "https://example.org/sample.mp3"},
        )
        assert r_over.status_code == 429
        assert "quota" in r_over.text.lower() or "limit" in r_over.text.lower()

    # Check ffmpeg normalize enforces timeout and -threads cap
    from pipeline import audio_normalizer

    src = tmp_path / "src.wav"
    src.write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt ")
    monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path)
    calls = []

    def _fake_run(cmd, **kwargs):
        calls.append((cmd, kwargs))
        if len(calls) == 1:
            return subprocess.CompletedProcess(cmd, 0, stdout="2.5\n", stderr="")
        out = Path(cmd[-1])
        out.write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt ")
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    with patch("pipeline.audio_normalizer.subprocess.run", side_effect=_fake_run):
        audio_normalizer.normalize(src, "job-norm-limits")

    ffmpeg_cmd, ffmpeg_kw = calls[-1]
    assert "-threads" in ffmpeg_cmd
    assert int(ffmpeg_kw.get("timeout", 0)) > 0


def test_production_dockerfiles_compose_and_security_scan_script():
    root_df = (REPO_ROOT / "Dockerfile").read_text(encoding="utf-8")
    fe_df = (REPO_ROOT / "frontend" / "Dockerfile").read_text(encoding="utf-8")
    assert "USER " in root_df and "USER root" not in root_df.splitlines()[-1]
    assert "USER " in fe_df and "USER root" not in fe_df.splitlines()[-1]

    prod_compose = REPO_ROOT / "docker-compose.prod.yml"
    assert prod_compose.exists()
    data = yaml.safe_load(prod_compose.read_text(encoding="utf-8"))
    services = data.get("services") or {}
    for svc_name in ("mongodb", "redis", "backend", "worker", "frontend"):
        assert svc_name in services

    # Databases have auth enabled and ZERO host port bindings
    assert not services["mongodb"].get("ports")
    assert not services["redis"].get("ports")

    # App containers drop capabilities, forbid new privileges, set read-only rootfs and resource limits
    for svc_name in ("backend", "worker", "frontend"):
        svc = services[svc_name]
        assert svc.get("read_only") is True
        assert "ALL" in (svc.get("cap_drop") or [])
        assert "no-new-privileges:true" in (svc.get("security_opt") or [])
        assert svc.get("healthcheck") is not None
        assert svc.get("mem_limit") or ((svc.get("deploy") or {}).get("resources") or {}).get("limits")

    # Isolated data network is internal
    nets = data.get("networks") or {}
    assert (nets.get("data_net") or {}).get("internal") is True

    # Security scan script exists
    assert (REPO_ROOT / "scripts" / "security_scan.py").exists()
