# EchoTag — Start Celery worker with correct PYTHONPATH
# Run from backend/ directory: .\start_worker.ps1
$env:PYTHONPATH = $PSScriptRoot
Write-Host "[EchoTag] PYTHONPATH set to: $env:PYTHONPATH"
.\.venv\Scripts\celery -A app.worker.celery_app worker --pool=solo --loglevel=info
