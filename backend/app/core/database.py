"""
EchoTag — Async MongoDB client (motor).
The client is created once at application startup and shared across all requests.
"""
import asyncio
import contextlib
import weakref

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

from app.core.config import settings

_clients: dict[int, AsyncIOMotorClient] = {}
_client_loops: dict[int, weakref.ReferenceType[asyncio.AbstractEventLoop]] = {}


def get_client() -> AsyncIOMotorClient:
    """Return a motor client bound to the current active event loop."""
    try:
        loop = asyncio.get_running_loop()
        loop_id = id(loop)
    except RuntimeError:
        loop = None
        loop_id = 0

    existing = _clients.get(loop_id)
    loop_ref = _client_loops.get(loop_id)
    stored_loop = loop_ref() if loop_ref is not None else None
    stale = (
        existing is None
        or (loop is not None and (stored_loop is not loop or loop.is_closed()))
    )
    if stale:
        if existing is not None and hasattr(existing, "close"):
            with contextlib.suppress(Exception):
                existing.close()
        _clients[loop_id] = AsyncIOMotorClient(
            settings.MONGO_URI,
            serverSelectionTimeoutMS=2500,
            connectTimeoutMS=2500,
        )
        if loop is not None:
            _client_loops[loop_id] = weakref.ref(loop)
        else:
            _client_loops.pop(loop_id, None)
    return _clients[loop_id]


def get_database() -> AsyncIOMotorDatabase:
    """Return the application database."""
    return get_client()[settings.MONGO_DB_NAME]


def close_client_for_loop(loop: asyncio.AbstractEventLoop | None = None) -> None:
    """Close and evict the Motor client associated with a closing worker loop."""
    if loop is None:
        return
    loop_id = id(loop)
    _client_loops.pop(loop_id, None)
    client = _clients.pop(loop_id, None)
    if client is not None and hasattr(client, "close"):
        with contextlib.suppress(Exception):
            client.close()


async def close_database() -> None:
    """Close all motor clients — call on application shutdown."""
    for client in list(_clients.values()):
        if hasattr(client, "close"):
            client.close()
    _clients.clear()
    _client_loops.clear()
