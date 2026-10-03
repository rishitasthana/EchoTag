"""
EchoTag — Authentication & User Profile Routes.

Endpoints:
  POST /api/v1/auth/signup  — Register new account
  POST /api/v1/auth/login   — Authenticate existing account
  GET  /api/v1/auth/me      — Get current user profile
  POST /api/v1/auth/demo    — 1-click evaluator login
"""
from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.api.v1.schemas import (
    AuthResponse,
    LoginRequest,
    SignUpRequest,
    UpdateProfileRequest,
    UserResponse,
)
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.models.user import (
    create_user,
    get_user_by_email,
    get_user_by_id,
    update_user_profile,
)

router = APIRouter(prefix="/auth", tags=["auth"])
bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
) -> dict | None:
    """Dependency: Extract and validate user from Bearer token."""
    if not credentials:
        return None
    token = credentials.credentials
    payload = decode_access_token(token)
    if not payload or "sub" not in payload:
        return None
    user = await get_user_by_id(payload["sub"])
    return user


async def require_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
) -> dict:
    """Dependency: Require an authenticated user."""
    user = await get_current_user(credentials)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token is missing, invalid, or expired.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def signup(payload: SignUpRequest) -> AuthResponse:
    """Create a new user account and return an access token."""
    email = payload.email.strip().lower()
    if not re.match(r"[^@]+@[^@]+\.[^@]+", email):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please provide a valid email address.",
        )

    if len(payload.password) < 6:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password must be at least 6 characters long.",
        )

    name = payload.name.strip()
    if not name:
        name = email.split("@")[0].capitalize()

    existing = await get_user_by_email(email)
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists. Please log in.",
        )

    p_hash = hash_password(payload.password)
    user = await create_user(email=email, password_hash=p_hash, name=name)

    token = create_access_token({"sub": user["user_id"], "email": user["email"]})
    return AuthResponse(
        access_token=token,
        user=UserResponse(**user),
    )


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest) -> AuthResponse:
    """Authenticate with email and password."""
    email = payload.email.strip().lower()
    user = await get_user_by_email(email)

    if not user or not verify_password(payload.password, user.get("password_hash", "")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password. Please check your credentials.",
        )

    user_public = {k: v for k, v in user.items() if k != "password_hash"}
    token = create_access_token({"sub": user["user_id"], "email": user["email"]})

    return AuthResponse(
        access_token=token,
        user=UserResponse(**user_public),
    )


@router.get("/me", response_model=UserResponse)
async def get_me(user: dict = Depends(require_current_user)) -> UserResponse:  # noqa: B008
    """Return profile of currently authenticated user."""
    return UserResponse(**user)


@router.put("/me", response_model=UserResponse)
async def update_me(
    payload: UpdateProfileRequest,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> UserResponse:
    """Update profile of currently authenticated user."""
    trimmed = payload.name.strip()
    if not trimmed:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Name cannot be empty.",
        )
    updated = await update_user_profile(user["user_id"], {"name": trimmed})
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    return UserResponse(**updated)


@router.post("/demo", response_model=AuthResponse)
async def login_demo() -> AuthResponse:
    """1-Click Evaluator Demo Sign-In."""
    demo_email = "alex.asthana@echotag.ai"
    user = await get_user_by_email(demo_email)
    if not user:
        p_hash = hash_password("EchoTagDemo2026!")
        user = await create_user(
            email=demo_email,
            password_hash=p_hash,
            name="Alex Asthana",
            tier="Pro Studio",
        )
    else:
        user = {k: v for k, v in user.items() if k != "password_hash"}

    token = create_access_token({"sub": user["user_id"], "email": user["email"]})
    return AuthResponse(
        access_token=token,
        user=UserResponse(**user),
    )
