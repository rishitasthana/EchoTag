"""
EchoTag — Team workspaces: people who share recordings, each with a role.
MongoDB collection: workspaces

  owner  — everything an editor can do, plus members, invites, renaming and deleting the workspace
  editor — see and edit the shared recordings, and share their own
  viewer — see, play, search and export the shared recordings

A recording still belongs to the user who made it. Sharing adds the workspace to its `workspace_ids`,
and only the person it belongs to can delete it, reprocess it or create a public link.
"""
from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from app.core.database import get_database

COLLECTION = "workspaces"
Role = Literal["owner", "editor", "viewer"]
ROLE_RANK = {"viewer": 1, "editor": 2, "owner": 3}
INVITE_DAYS = 7


async def ensure_workspace_indexes() -> None:
    db = get_database()
    await db[COLLECTION].create_index("workspace_id", unique=True)
    await db[COLLECTION].create_index("members.user_id")
    await db[COLLECTION].create_index("invites.token_hash")
    await db["jobs"].create_index("workspace_ids")


def role_of(workspace: dict[str, Any], user_id: str) -> str | None:
    return next((m["role"] for m in workspace.get("members", []) if m["user_id"] == user_id), None)


async def create_workspace(name: str, user_id: str) -> dict[str, Any]:
    now = datetime.now(UTC)
    doc = {
        "workspace_id": str(uuid.uuid4()),
        "name": name,
        "created_at": now,
        "members": [{"user_id": user_id, "role": "owner", "joined_at": now}],
        "invites": [],
    }
    await get_database()[COLLECTION].insert_one(dict(doc))
    return doc


async def list_workspaces(user_id: str) -> list[dict[str, Any]]:
    cursor = get_database()[COLLECTION].find({"members.user_id": user_id}, {"_id": 0}).sort("created_at", 1)
    return await cursor.to_list(length=200)


async def get_workspace(workspace_id: str) -> dict[str, Any] | None:
    return await get_database()[COLLECTION].find_one({"workspace_id": workspace_id}, {"_id": 0})


async def rename_workspace(workspace_id: str, name: str) -> None:
    await get_database()[COLLECTION].update_one({"workspace_id": workspace_id}, {"$set": {"name": name}})


async def delete_workspace(workspace_id: str) -> None:
    """Delete the workspace. The recordings stay with the people they belong to."""
    db = get_database()
    await db[COLLECTION].delete_one({"workspace_id": workspace_id})
    await db["jobs"].update_many({"workspace_ids": workspace_id}, {"$pull": {"workspace_ids": workspace_id}})


# ── Members ───────────────────────────────────────────────────────────────────

# Both changes below match only while another owner exists, in the same database operation as the change
# itself, so two owners leaving at the same moment can't leave a workspace without one.
def _another_owner(user_id: str) -> dict[str, Any]:
    return {"members": {"$elemMatch": {"role": "owner", "user_id": {"$ne": user_id}}}}


async def set_member_role(workspace_id: str, user_id: str, role: Role) -> bool:
    """Returns False when this would leave the workspace without an owner, or the member is gone."""
    query: dict[str, Any] = {"workspace_id": workspace_id, "members.user_id": user_id}
    if role != "owner":
        query = {"$and": [query, _another_owner(user_id)]}
    result = await get_database()[COLLECTION].update_one(
        query,
        {"$set": {"members.$[member].role": role}},
        array_filters=[{"member.user_id": user_id}],
    )
    return result.matched_count > 0


async def remove_member(workspace_id: str, user_id: str) -> bool:
    """Remove a member and stop sharing their recordings. Returns False for the last owner."""
    db = get_database()
    result = await db[COLLECTION].update_one(
        {"$and": [{"workspace_id": workspace_id, "members.user_id": user_id}, _another_owner(user_id)]},
        {"$pull": {"members": {"user_id": user_id}}},
    )
    if not result.matched_count:
        return False
    await db["jobs"].update_many(
        {"user_id": user_id, "workspace_ids": workspace_id}, {"$pull": {"workspace_ids": workspace_id}}
    )
    return True


# ── Invites ───────────────────────────────────────────────────────────────────

def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def is_open(invite: dict[str, Any]) -> bool:
    expires = invite["expires_at"]
    return (expires if expires.tzinfo else expires.replace(tzinfo=UTC)) > datetime.now(UTC)


async def create_invite(workspace_id: str, role: Role) -> tuple[str, dict[str, Any]]:
    """
    Create a link that one person can use once. It isn't tied to an email address, because EchoTag doesn't
    check that people own the address they sign up with. Only a hash of the token is stored.
    """
    token = secrets.token_urlsafe(24)
    now = datetime.now(UTC)
    invite = {
        "invite_id": uuid.uuid4().hex,
        "token_hash": _hash(token),
        "role": role,
        "created_at": now,
        "expires_at": now + timedelta(days=INVITE_DAYS),
    }
    await get_database()[COLLECTION].update_one({"workspace_id": workspace_id}, {"$push": {"invites": invite}})
    return token, invite


async def revoke_invite(workspace_id: str, invite_id: str) -> bool:
    result = await get_database()[COLLECTION].update_one(
        {"workspace_id": workspace_id}, {"$pull": {"invites": {"invite_id": invite_id}}}
    )
    return result.modified_count > 0


async def find_invite(token: str) -> tuple[dict[str, Any], dict[str, Any]] | None:
    """Return (workspace, invite) for a link that still works."""
    workspace = await get_database()[COLLECTION].find_one({"invites.token_hash": _hash(token)}, {"_id": 0})
    if not workspace:
        return None
    invite = next(i for i in workspace["invites"] if i["token_hash"] == _hash(token))
    return (workspace, invite) if is_open(invite) else None


async def accept_invite(token: str, user_id: str) -> dict[str, Any] | None:
    """Join the workspace. Using the link and adding the member happen together, so it works only once."""
    found = await find_invite(token)
    if not found:
        return None
    workspace, invite = found
    if role_of(workspace, user_id):
        return workspace  # already a member: keep the link for the person it was meant for
    result = await get_database()[COLLECTION].update_one(
        {
            "workspace_id": workspace["workspace_id"],
            "invites.invite_id": invite["invite_id"],
            "members.user_id": {"$ne": user_id},
        },
        {
            "$pull": {"invites": {"invite_id": invite["invite_id"]}},
            "$push": {"members": {"user_id": user_id, "role": invite["role"], "joined_at": datetime.now(UTC)}},
        },
    )
    return await get_workspace(workspace["workspace_id"]) if result.modified_count else None


# ── Recordings ────────────────────────────────────────────────────────────────

async def job_role(job: dict[str, Any], user_id: str) -> str | None:
    """What the user is for this recording: its owner, or the best role a shared workspace gives them."""
    if job.get("user_id") and job["user_id"] == user_id:
        return "owner"
    workspace_ids = job.get("workspace_ids") or []
    if not workspace_ids or not user_id:
        return None
    cursor = get_database()[COLLECTION].find(
        {"workspace_id": {"$in": workspace_ids}, "members.user_id": user_id}, {"_id": 0, "members": 1}
    )
    roles = [role_of(w, user_id) for w in await cursor.to_list(length=None)]
    # Owning a workspace doesn't make someone else's recording yours, so editor is the most it can give.
    return max(("editor" if r == "owner" else r for r in roles if r), key=ROLE_RANK.__getitem__, default=None)


async def visible_jobs_query(user_id: str) -> dict[str, Any]:
    """A MongoDB filter for every recording the user may see: their own and the ones shared with them."""
    workspace_ids = [w["workspace_id"] for w in await list_workspaces(user_id)]
    return {"$or": [{"user_id": user_id}, {"workspace_ids": {"$in": workspace_ids}}]}


async def share_recording(workspace_id: str, job_id: str) -> None:
    await get_database()["jobs"].update_one({"job_id": job_id}, {"$addToSet": {"workspace_ids": workspace_id}})


async def unshare_recording(workspace_id: str, job_id: str) -> None:
    await get_database()["jobs"].update_one({"job_id": job_id}, {"$pull": {"workspace_ids": workspace_id}})
