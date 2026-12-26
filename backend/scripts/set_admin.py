"""
Make a user an administrator, who can see server health and everyone's processing figures.

    python -m scripts.set_admin person@example.com
    python -m scripts.set_admin person@example.com --remove

There is no way to do this through the website or the API on purpose.
"""
import argparse
import asyncio

from app.core.database import get_database


async def set_admin(email: str, is_admin: bool) -> bool:
    result = await get_database()["users"].update_one(
        {"email": email.strip().lower()}, {"$set": {"is_admin": is_admin}}
    )
    return result.matched_count > 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Make a user an administrator.")
    parser.add_argument("email")
    parser.add_argument("--remove", action="store_true", help="take the role away again")
    args = parser.parse_args()
    if not asyncio.run(set_admin(args.email, not args.remove)):
        raise SystemExit(f"No account uses {args.email}.")
    print(f"{args.email} is {'no longer' if args.remove else 'now'} an administrator.")
