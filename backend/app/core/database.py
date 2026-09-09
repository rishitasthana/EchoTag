"""
EchoTag — Async MongoDB client (motor).
The client is created once at application startup and shared across all requests.
"""
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

from app.core.config import settings

_client: AsyncIOMotorClient | None = None


def get_client() -> AsyncIOMotorClient:
    """Return the shared motor client, initialising it if needed."""
    global _client
    if _client is None:
        _client = AsyncIOMotorClient(settings.MONGO_URI)
    return _client


def get_database() -> AsyncIOMotorDatabase:
    """Return the application database."""
    return get_client()[settings.MONGO_DB_NAME]


async def close_database() -> None:
    """Close the motor client — call on application shutdown."""
    global _client
    if _client is not None:
        _client.close()
        _client = None
