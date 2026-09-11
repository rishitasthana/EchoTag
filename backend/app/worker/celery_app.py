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
"""
from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "echotag",
    broker=settings.REDIS_URL,
    backend=settings.REDIS_URL,
    include=["app.worker.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    # Retry policy — tasks that fail will NOT auto-retry by default.
    # Individual tasks can override this.
    task_acks_late=True,
    worker_prefetch_multiplier=1,
)
