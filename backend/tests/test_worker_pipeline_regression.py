"""
Regression test for VERIFY-API-INGEST-CORE:
Reproduce Celery's `cwd_in_path()` removing `backend/` from `sys.path` after task module import,
ensuring `process_audio_task` can always import `pipeline.*` inside the worker.
"""
import importlib
import shutil
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch


def test_worker_task_imports_pipeline_when_backend_root_removed_from_sys_path():
    """
    When Celery CLI boots via `cwd_in_path()`, backend root is present during import and
    removed on context exit. `process_audio_task` must still resolve `pipeline.*` modules.
    """
    import app.worker.tasks as tasks_mod

    backend_root = str(Path(__file__).resolve().parents[1])
    saved_path = list(sys.path)
    saved_modules = {k: v for k, v in sys.modules.items() if k == "pipeline" or k.startswith("pipeline.")}

    try:
        # Remove backend root and relative CWD entries cleanly (simulating cwd_in_path __exit__)
        sys.path[:] = [p for p in sys.path if p not in ("", backend_root, str(Path(backend_root).resolve()))]
        for k in list(saved_modules):
            sys.modules.pop(k, None)
        importlib.invalidate_caches()

        # Run task body up to normalization import with dummy missing job? No, mock _run_async returning job doc
        fake_job = {"job_id": "reg-worker-1", "original_path": "missing.wav", "options": {}}
        with (
            patch("app.models.job.get_job", new=lambda *_a, **_kw: None),
            patch("app.models.job.update_job_status", new=lambda *_a, **_kw: None),
            patch("app.worker.tasks._run_async", side_effect=[fake_job, *[None] * 6]),
        ):
            # If pipeline.* fails to import, process_audio_task retries/raises ModuleNotFoundError
            try:
                tasks_mod.process_audio_task.run("reg-worker-1")
            except ModuleNotFoundError as exc:
                raise AssertionError(f"Worker failed to resolve pipeline module: {exc}") from exc
            except (FileNotFoundError, RuntimeError, OSError, ValueError, subprocess.CalledProcessError) as exc:
                assert exc is not None

        assert "pipeline.audio_normalizer" in sys.modules
    finally:
        shutil.rmtree(Path(backend_root) / "uploads" / "reg-worker-1", ignore_errors=True)
        sys.path[:] = saved_path
        for k, v in saved_modules.items():
            sys.modules[k] = v
