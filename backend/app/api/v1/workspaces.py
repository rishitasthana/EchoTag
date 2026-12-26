"""
EchoTag — Team workspaces API. app/models/workspace.py explains the roles.

  GET/POST          /workspaces
  GET/PATCH/DELETE  /workspaces/{id}
  PUT/DELETE        /workspaces/{id}/members/{user_id}
  POST              /workspaces/{id}/invites            DELETE /workspaces/{id}/invites/{invite_id}
  GET               /workspace-invites/{token}          POST   /workspace-invites/{token}/accept
  PUT/DELETE        /workspaces/{id}/recordings/{job_id}
"""
from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, StringConstraints

from app.api.v1.auth import (
    require_current_user,
    require_job_owner,
    require_non_demo_user,
)
from app.api.v1.schemas import JobSummaryItem
from app.core.config import settings
from app.core.database import get_database
from app.core.logging_config import audit_log
from app.core.rate_limit import check_rate_limit
from app.models import workspace as store
from app.models.job import get_job, list_jobs

router = APIRouter(tags=["workspaces"])

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
RoleName = Literal["owner", "editor", "viewer"]


class WorkspaceName(BaseModel):
    name: Name


class RoleRequest(BaseModel):
    role: RoleName


class InviteRequest(BaseModel):
    # Ownership is given to a member who has joined, never through a link.
    role: Literal["editor", "viewer"] = "viewer"


class WorkspaceSummary(BaseModel):
    workspace_id: str
    name: str
    role: RoleName
    members_count: int
    recordings_count: int


class WorkspaceList(BaseModel):
    workspaces: list[WorkspaceSummary]


class Member(BaseModel):
    user_id: str
    name: str
    email: str
    role: RoleName


class Invite(BaseModel):
    invite_id: str
    role: RoleName
    expires_at: datetime


class CreatedInvite(Invite):
    token: str  # shown only once


class SharedRecording(JobSummaryItem):
    owner_name: str


class WorkspaceDetail(BaseModel):
    workspace_id: str
    name: str
    role: RoleName
    members: list[Member]
    invites: list[Invite]
    recordings: list[SharedRecording]


class InvitePreview(BaseModel):
    workspace_id: str
    workspace_name: str
    role: RoleName
    already_member: bool


async def _workspace_as(workspace_id: str, user: dict, minimum: RoleName = "viewer") -> tuple[dict, str]:
    """The workspace and the user's role: 404 for people outside it, 403 for members whose role is too low."""
    workspace = await store.get_workspace(workspace_id)
    role = store.role_of(workspace, user["user_id"]) if workspace else None
    if workspace is None or role is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    if store.ROLE_RANK[role] < store.ROLE_RANK[minimum]:
        raise HTTPException(status_code=403, detail=f"Only a workspace {minimum} can do this.")
    return workspace, role


async def _summary(workspace: dict, user_id: str) -> WorkspaceSummary:
    return WorkspaceSummary(
        workspace_id=workspace["workspace_id"],
        name=workspace["name"],
        role=store.role_of(workspace, user_id),
        members_count=len(workspace["members"]),
        recordings_count=await get_database()["jobs"].count_documents({"workspace_ids": workspace["workspace_id"]}),
    )


@router.get("/workspaces", response_model=WorkspaceList)
async def get_workspaces(user: dict = Depends(require_current_user)) -> WorkspaceList:  # noqa: B008
    found = await store.list_workspaces(user["user_id"])
    return WorkspaceList(workspaces=[await _summary(w, user["user_id"]) for w in found])


@router.post("/workspaces", response_model=WorkspaceSummary, status_code=status.HTTP_201_CREATED)
async def create_workspace(
    payload: WorkspaceName,
    user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> WorkspaceSummary:
    if len(await store.list_workspaces(user["user_id"])) >= 50:
        raise HTTPException(status_code=409, detail="You are already in 50 workspaces, which is the limit.")
    workspace = await store.create_workspace(payload.name, user["user_id"])
    audit_log("workspace.created", user_id=user["user_id"], workspace_id=workspace["workspace_id"])
    return await _summary(workspace, user["user_id"])


@router.get("/workspaces/{workspace_id}", response_model=WorkspaceDetail)
async def get_workspace(
    workspace_id: str,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> WorkspaceDetail:
    workspace, role = await _workspace_as(workspace_id, user)
    rows = await get_database()["users"].find(
        {"user_id": {"$in": [m["user_id"] for m in workspace["members"]]}},
        {"_id": 0, "user_id": 1, "name": 1, "email": 1},
    ).to_list(length=None)
    people = {row["user_id"]: row for row in rows}
    names = {user_id: row["name"] for user_id, row in people.items()}
    return WorkspaceDetail(
        workspace_id=workspace_id,
        name=workspace["name"],
        role=role,
        members=[
            Member(role=m["role"], **people[m["user_id"]]) for m in workspace["members"] if m["user_id"] in people
        ],
        invites=[Invite(**i) for i in workspace["invites"] if role == "owner" and store.is_open(i)],
        recordings=[
            # Where the owner stopped listening is nobody else's business.
            SharedRecording(**{**job, "playback_position": 0.0}, owner_name=names.get(job["user_id"], "Former member"))
            for job in await list_jobs(workspace_id=workspace_id, limit=200)
        ],
    )


@router.patch("/workspaces/{workspace_id}", response_model=WorkspaceSummary)
async def rename_workspace(
    workspace_id: str,
    payload: WorkspaceName,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> WorkspaceSummary:
    workspace, _ = await _workspace_as(workspace_id, user, "owner")
    await store.rename_workspace(workspace_id, payload.name)
    return await _summary({**workspace, "name": payload.name}, user["user_id"])


@router.delete("/workspaces/{workspace_id}")
async def delete_workspace(
    workspace_id: str,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    """Delete the workspace. The recordings stay with the people they belong to."""
    await _workspace_as(workspace_id, user, "owner")
    await store.delete_workspace(workspace_id)
    audit_log("workspace.deleted", user_id=user["user_id"], workspace_id=workspace_id)
    return {"status": "ok"}


# ── Members ───────────────────────────────────────────────────────────────────

@router.put("/workspaces/{workspace_id}/members/{member_id}")
async def change_role(
    workspace_id: str,
    member_id: str,
    payload: RoleRequest,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    workspace, _ = await _workspace_as(workspace_id, user, "owner")
    if not store.role_of(workspace, member_id):
        raise HTTPException(status_code=404, detail="Member not found.")
    if not await store.set_member_role(workspace_id, member_id, payload.role):
        raise HTTPException(status_code=409, detail="A workspace needs at least one owner.")
    audit_log("workspace.role_changed", user_id=user["user_id"], workspace_id=workspace_id,
              member_id=member_id, role=payload.role)
    return {"status": "ok", "role": payload.role}


@router.delete("/workspaces/{workspace_id}/members/{member_id}")
async def remove_member(
    workspace_id: str,
    member_id: str,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    """Owners can remove anyone, and every member can leave. Their recordings stop being shared."""
    leaving = member_id == user["user_id"]
    workspace, _ = await _workspace_as(workspace_id, user, "viewer" if leaving else "owner")
    if not store.role_of(workspace, member_id):
        raise HTTPException(status_code=404, detail="Member not found.")
    if not await store.remove_member(workspace_id, member_id):
        raise HTTPException(status_code=409, detail="Make someone else an owner first, or delete the workspace.")
    audit_log("workspace.member_removed", user_id=user["user_id"], workspace_id=workspace_id, member_id=member_id)
    return {"status": "ok"}


# ── Invites ───────────────────────────────────────────────────────────────────

@router.post("/workspaces/{workspace_id}/invites", response_model=CreatedInvite, status_code=201)
async def create_invite(
    workspace_id: str,
    payload: InviteRequest,
    user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> CreatedInvite:
    workspace, _ = await _workspace_as(workspace_id, user, "owner")
    if sum(store.is_open(i) for i in workspace["invites"]) >= 50:
        raise HTTPException(status_code=409, detail="There are 50 unused invites. Cancel some first.")
    token, invite = await store.create_invite(workspace_id, payload.role)
    audit_log("workspace.invite_created", user_id=user["user_id"], workspace_id=workspace_id, role=payload.role)
    return CreatedInvite(token=token, **invite)


@router.delete("/workspaces/{workspace_id}/invites/{invite_id}")
async def cancel_invite(
    workspace_id: str,
    invite_id: str,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    await _workspace_as(workspace_id, user, "owner")
    if not await store.revoke_invite(workspace_id, invite_id):
        raise HTTPException(status_code=404, detail="Invite not found.")
    return {"status": "ok"}


INVITE_GONE = "This invite link was already used, cancelled or has expired. Ask for a new one."


@router.get("/workspace-invites/{token}", response_model=InvitePreview)
async def preview_invite(
    token: str,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> InvitePreview:
    check_rate_limit(f"invite:{user['user_id']}", settings.AUTH_RATE_LIMIT_PER_MIN)
    found = await store.find_invite(token)
    if not found:
        raise HTTPException(status_code=404, detail=INVITE_GONE)
    workspace, invite = found
    return InvitePreview(
        workspace_id=workspace["workspace_id"],
        workspace_name=workspace["name"],
        role=invite["role"],
        already_member=store.role_of(workspace, user["user_id"]) is not None,
    )


@router.post("/workspace-invites/{token}/accept", response_model=WorkspaceSummary)
async def accept_invite(
    token: str,
    user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> WorkspaceSummary:
    check_rate_limit(f"invite:{user['user_id']}", settings.AUTH_RATE_LIMIT_PER_MIN)
    workspace = await store.accept_invite(token, user["user_id"])
    if not workspace:
        raise HTTPException(status_code=404, detail=INVITE_GONE)
    audit_log("workspace.joined", user_id=user["user_id"], workspace_id=workspace["workspace_id"])
    return await _summary(workspace, user["user_id"])


# ── Recordings ────────────────────────────────────────────────────────────────

@router.put("/workspaces/{workspace_id}/recordings/{job_id}")
async def share_recording(
    workspace_id: str,
    job_id: str,
    user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> dict:
    """Share one of your own recordings with the workspace."""
    await _workspace_as(workspace_id, user, "editor")
    await require_job_owner(job_id, user)
    await store.share_recording(workspace_id, job_id)
    audit_log("workspace.recording_shared", user_id=user["user_id"], workspace_id=workspace_id, job_id=job_id)
    return {"status": "ok"}


@router.delete("/workspaces/{workspace_id}/recordings/{job_id}")
async def unshare_recording(
    workspace_id: str,
    job_id: str,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    """Stop sharing. The person it belongs to can do this, and so can a workspace owner."""
    _, role = await _workspace_as(workspace_id, user)
    job = await get_job(job_id)
    if job is None or workspace_id not in (job.get("workspace_ids") or []):
        raise HTTPException(status_code=404, detail="Recording not found in this workspace.")
    if role != "owner" and job.get("user_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only its owner or a workspace owner can do this.")
    await store.unshare_recording(workspace_id, job_id)
    audit_log("workspace.recording_unshared", user_id=user["user_id"], workspace_id=workspace_id, job_id=job_id)
    return {"status": "ok"}
