"""
EchoTag — Async MongoDB client (motor).
The client is created once at application startup and shared across all requests.
"""
import asyncio

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

from app.core.config import settings

_clients: dict[int, AsyncIOMotorClient] = {}


def get_client() -> AsyncIOMotorClient:
    """Return a motor client bound to the current event loop."""
    try:
        loop = asyncio.get_running_loop()
        loop_id = id(loop)
    except RuntimeError:
        loop_id = 0

    if loop_id not in _clients:
        _clients[loop_id] = AsyncIOMotorClient(
            settings.MONGO_URI,
            serverSelectionTimeoutMS=2500,
            connectTimeoutMS=2500,
        )
    return _clients[loop_id]


def get_database() -> AsyncIOMotorDatabase:
    """Return the application database."""
    return get_client()[settings.MONGO_DB_NAME]


async def close_database() -> None:
    """Close all motor clients — call on application shutdown."""
    for client in list(_clients.values()):
        client.close()
    _clients.clear()
