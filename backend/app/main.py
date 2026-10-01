"""
EchoTag — FastAPI application entry point.
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.routes import router as v1_router
from app.core.config import settings
from app.core.database import close_database, get_database


@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── Startup ───────────────────────────────────────────────────────────────
    # Trigger a lightweight ping to confirm MongoDB is reachable.
    db = get_database()
    await db.command("ping")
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
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(v1_router, prefix="/api/v1")


@app.get("/health")
async def health():
    return {"status": "ok", "version": "0.1.0"}
