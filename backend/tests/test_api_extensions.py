"""
EchoTag — Tests for API extensions: HTML export, URL schema, and SSE generator.
"""
from app.api.v1.exports import _to_html
from app.api.v1.schemas import ImportUrlRequest


def test_html_export_structure():
    mock_job = {
        "filename": "lecture_neural_networks.mp3",
        "language": "en",
        "chapters": [
            {
                "start": 0.0,
                "end": 65.0,
                "title": "Introduction to Perceptrons",
                "summary": "Covers foundational single-layer perceptron units.",
            }
        ],
        "transcript": [
            {
                "start": 0.0,
                "end": 4.5,
                "text": "Welcome to deep learning lecture one.",
                "speaker": "Prof. Rao",
            }
        ],
    }
    html = _to_html(mock_job)
    assert "<!DOCTYPE html>" in html
    assert "lecture_neural_networks" in html
    assert "Introduction to Perceptrons" in html
    assert "Prof. Rao" in html
    assert "Welcome to deep learning lecture one." in html


def test_import_url_schema():
    req = ImportUrlRequest(url="https://example.com/audio.mp3", force=True)
    assert req.url == "https://example.com/audio.mp3"
    assert req.force is True
