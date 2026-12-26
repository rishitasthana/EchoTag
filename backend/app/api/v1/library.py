"""
EchoTag — Questions across the whole library.

  POST /api/v1/ask — answer from every recording the user can see, with a link to each exact moment
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from app.api.v1.auth import require_current_user
from app.api.v1.schemas import AskLibraryRequest, AskLibraryResponse
from app.core.config import settings
from app.core.rate_limit import check_rate_limit
from app.models.workspace import get_workspace, role_of, visible_jobs_query
from app.services.library_index import ask_library

router = APIRouter(tags=["library"])


@router.post("/ask", response_model=AskLibraryResponse)
async def ask_whole_library(
    payload: AskLibraryRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> AskLibraryResponse:
    """Answer a question from every finished recording the user can see, citing the exact moments."""
    check_rate_limit(f"ask:{current_user['user_id']}", settings.ASK_RATE_LIMIT_PER_MIN)
    # Access is decided here, before any text is searched or sent to an LLM.
    if payload.workspace_id:
        workspace = await get_workspace(payload.workspace_id)
        if not workspace or not role_of(workspace, current_user["user_id"]):
            raise HTTPException(status_code=404, detail="Workspace not found.")
        query = {"workspace_ids": payload.workspace_id}
    else:
        query = await visible_jobs_query(current_user["user_id"])
    return AskLibraryResponse(**await ask_library(payload.question, query))
