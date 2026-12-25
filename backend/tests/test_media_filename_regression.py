"""Regression: Range requests returned HTTP 500 when the recording's filename was not latin-1 encodable."""
from __future__ import annotations

from pathlib import Path
from urllib.parse import unquote

import pytest
from app.api.v1.routes import _serve_media_with_range
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient


def _get_range(tmp_path: Path, filename: str):
    media = tmp_path / "media.m4a"
    media.write_bytes(b"0123456789")
    probe = FastAPI()

    @probe.get("/media")
    def media_route(request: Request):
        return _serve_media_with_range(request, media, "audio/mp4", filename)

    return TestClient(probe).get("/media", headers={"Range": "bytes=2-5"})


@pytest.mark.parametrize(
    "filename",
    ["व्याख्यान.m4a", "Prof’s talk – 1.m4a", 'say "hi".m4a', "line\r\nbreak.m4a"],
)
def test_range_request_encodes_unsafe_filenames(tmp_path: Path, filename: str):
    res = _get_range(tmp_path, filename)

    assert res.status_code == 206
    assert res.content == b"2345"
    prefix = "inline; filename*=utf-8''"
    disposition = res.headers["content-disposition"]
    assert disposition.startswith(prefix)
    assert unquote(disposition.removeprefix(prefix)) == filename


def test_range_request_keeps_plain_filename_header_unchanged(tmp_path: Path):
    res = _get_range(tmp_path, "my lecture 1.m4a")

    assert res.status_code == 206
    assert res.headers["content-disposition"] == 'inline; filename="my lecture 1.m4a"'
