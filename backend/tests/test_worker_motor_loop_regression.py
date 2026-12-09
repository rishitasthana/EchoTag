"""Regression test: _run_async / database.get_client never reuse dead Motor clients across closed loops."""
from __future__ import annotations

import asyncio

from app.core import database
from app.worker.tasks import _run_async


async def _grab_client():
    return database.get_client()


def test_run_async_closes_loop_client_and_never_reuses_closed_loop_client() -> None:
    database._clients.clear()
    c1 = _run_async(_grab_client())
    # After _run_async closes its loop, its loop-bound client must not linger in _clients.
    assert c1 not in database._clients.values()

    # Even if an entry exists in _clients under a reused id(loop) from another loop object,
    # get_client() must replace it rather than returning a stale client for a different loop.
    async def _probe_reused_id():
        active_loop = asyncio.get_running_loop()
        fake_stale_client = object()
        database._clients[id(active_loop)] = fake_stale_client  # type: ignore[assignment]
        fresh = database.get_client()
        assert fresh is not fake_stale_client
        return fresh

    c2 = _run_async(_probe_reused_id())
    assert c2 is not None
    assert c2 not in database._clients.values()
