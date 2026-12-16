"""
EchoTag — FastAPI application entry point.
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError

from app.api.v1.routes import live_capture_websocket
from app.api.v1.routes import router as v1_router
from app.core.config import settings
from app.core.database import close_database, get_database
from app.core.logging_config import install_log_redaction
from app.core.security import validate_production_secrets
from app.models.session import ensure_session_indexes
from app.models.stream_token import ensure_stream_token_indexes

install_log_redaction()


async def recover_stuck_jobs() -> int:
    """Mark any jobs left in processing states across server restarts as failed so Retry works."""
    db = get_database()
    result = await db["jobs"].update_many(
        {"status": {"$in": ["processing", "queued", "transcribing", "segmenting", "summarizing"]}},
        {
            "$set": {
                "status": "failed",
                "failed_stage": "startup_recovery",
                "error": "Processing interrupted by server restart. Click Retry to reprocess.",
            }
        },
    )
    return int(result.modified_count)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── Startup ───────────────────────────────────────────────────────────────
    validate_production_secrets()
    # Trigger a lightweight ping to confirm MongoDB is reachable.
    db = get_database()
    await db.command("ping")
    await ensure_stream_token_indexes()
    await ensure_session_indexes()
    recovered = await recover_stuck_jobs()
    if recovered:
        print(f"[main] Marked {recovered} interrupted processing job(s) as failed for Retry.")
    print("[main] MongoDB connection verified.")
    yield
    # ── Shutdown ──────────────────────────────────────────────────────────────
    await close_database()
    print("[main] MongoDB connection closed.")


app = FastAPI(
    title="EchoTag API",
    description="Audio transcription, semantic chapter segmentation, and interactive playback.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "X-API-Key", "Range"],
    expose_headers=["Retry-After", "Content-Disposition", "X-PII-Redacted-Count", "Content-Range"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Attach strict defensive security headers to every HTTP response."""
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    response.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")
    response.headers.setdefault(
        "Permissions-Policy",
        "microphone=(self), camera=(), geolocation=(), payment=(), usb=()",
    )
    if (settings.ENVIRONMENT or "").strip().lower() == "production":
        response.headers.setdefault(
            "Strict-Transport-Security",
            "max-age=31536000; includeSubDomains",
        )
    req_path = request.url.path
    if any(
        seg in req_path
        for seg in ("/media/", "/audio/", "/export/", "/shared/", "/events", "/thumbnail", "/auth/stream-token")
    ):
        response.headers["Referrer-Policy"] = "no-referrer"
    else:
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; base-uri 'self'; object-src 'none'; "
        "img-src 'self' data: blob:; media-src 'self' blob: data:; "
        "connect-src 'self' ws: wss:; script-src 'self'; "
        "style-src 'self'; font-src 'self'; frame-ancestors 'none'",
    )
    return response


app.include_router(v1_router, prefix="/api/v1")


@app.websocket("/ws/live")
async def root_live_ws(websocket: WebSocket):
    """Direct `/ws/live` WebSocket alias delegating to `/api/v1/ws/live`."""
    await live_capture_websocket(websocket)


@app.exception_handler(PyMongoError)
async def mongo_error_handler(request: Request, exc: PyMongoError):
    """Fail fast with HTTP 503 when MongoDB is unreachable instead of hanging or returning 500."""
    return JSONResponse(
        status_code=503,
        content={"detail": f"Database service temporarily unavailable ({type(exc).__name__})."},
    )


@app.get("/health")
async def health():
    return {"status": "ok", "version": "0.1.0"}
