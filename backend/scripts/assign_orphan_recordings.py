"""
EchoTag — Assign orphan recordings migration script.

Usage:
    python -m scripts.assign_orphan_recordings <user_email>
    or
    python backend/scripts/assign_orphan_recordings.py <user_email>
"""
import asyncio
import sys
from pathlib import Path

# Ensure backend root is on sys.path
backend_root = Path(__file__).resolve().parent.parent
if str(backend_root) not in sys.path:
    sys.path.insert(0, str(backend_root))

from app.core.database import close_database, get_database


async def assign_orphan_recordings(email: str) -> int:
    db = get_database()
    user = await db["users"].find_one({"email": email.strip().lower()})
    if not user:
        print(f"[-] Error: User with email '{email}' not found in database.")
        return 0

    user_id = user["user_id"]
    query = {"$or": [{"user_id": None}, {"user_id": {"$exists": False}}]}
    count_before = await db["jobs"].count_documents(query)

    if count_before == 0:
        print("[i] No orphan recordings found without a user_id.")
        return 0

    result = await db["jobs"].update_many(query, {"$set": {"user_id": user_id}})
    print(f"[+] Successfully assigned {result.modified_count} orphan recording(s) to '{email}' (user_id: {user_id}).")
    return result.modified_count


async def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python assign_orphan_recordings.py <user_email>")
        sys.exit(1)

    email = sys.argv[1]
    try:
        await assign_orphan_recordings(email)
    finally:
        await close_database()


if __name__ == "__main__":
    asyncio.run(main())
