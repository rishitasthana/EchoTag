"""
Regression test for PipelineOptions.whisper_model respecting settings.WHISPER_MODEL_SIZE.
"""
from app.api.v1.schemas import PipelineOptions
from app.core.config import settings


def test_pipeline_options_defaults_whisper_model_from_settings(monkeypatch):
    monkeypatch.setattr(settings, "WHISPER_MODEL_SIZE", "base")
    opts = PipelineOptions()
    assert opts.whisper_model == "base"

    # Explicit override still honored
    opts_small = PipelineOptions(whisper_model="small")
    assert opts_small.whisper_model == "small"
