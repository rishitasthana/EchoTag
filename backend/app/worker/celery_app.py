"""
EchoTag — Celery application instance.

Redis is used as both the broker (transports task messages) and the result
backend (stores task return values / status).

Windows note: The default "prefork" pool uses os.fork() which is unavailable
on Windows. Start the worker with --pool=solo for single-process dev, or use
gevent/eventlet for concurrency on Windows. This is a dev-only constraint;
Linux production deployments use the default prefork pool automatically.

Start the worker:
  celery -A app.worker.celery_app worker --pool=solo --loglevel=info

Start the beat scheduler (for periodic cleanup):
  celery -A app.worker.celery_app beat --loglevel=info
"""
import sys
from pathlib import Path

# Ensure the backend root is on sys.path so `import pipeline.*` always works,
# regardless of the directory Celery is launched from.
_backend_root = Path(__file__).resolve().parents[2]  # .../backend/
if str(_backend_root) not in sys.path:
    sys.path.insert(0, str(_backend_root))

from celery import Celery
from celery.schedules import crontab

from app.core.config import settings

celery_app = Celery(
    "echotag",
    broker=settings.REDIS_URL,
    backend=settings.REDIS_URL,
    include=["app.worker.tasks", "app.worker.cleanup"],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    # Retry policy — tasks that fail will NOT auto-retry by default.
    # Individual tasks can override this (see tasks.py).
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    # ── Beat schedule: periodic tasks ─────────────────────────────────────
    beat_schedule={
        "cleanup-expired-jobs": {
            "task": "echotag.cleanup_expired_jobs",
            "schedule": crontab(hour=3, minute=0),  # Run daily at 3:00 AM UTC
            "options": {"queue": "default"},
        },
        "poll-rss-subscriptions": {
            "task": "echotag.poll_rss_subscriptions",
            "schedule": crontab(minute=f"*/{max(5, int(settings.RSS_POLL_INTERVAL_MINUTES))}"),
            "options": {"queue": "default"},
        },
        "poll-watch-directory": {
            "task": "echotag.poll_watch_dir",
            "schedule": crontab(minute="*/10"),
            "options": {"queue": "default"},
        },
    },
)
