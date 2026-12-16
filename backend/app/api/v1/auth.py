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

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer

from app.api.v1.schemas import (
    AuthResponse,
    LoginRequest,
    SignUpRequest,
    StreamTokenRequest,
    StreamTokenResponse,
    UpdateProfileRequest,
    UserResponse,
)
from app.core.config import settings
from app.core.rate_limit import check_rate_limit
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.models.api_key import authenticate_api_key
from app.models.job import get_job
from app.models.stream_token import create_stream_token, validate_stream_token
from app.models.user import (
    create_user,
    get_user_by_email,
    get_user_by_id,
    update_user_profile,
)
from app.services.demo_seed import ensure_demo_recording

router = APIRouter(prefix="/auth", tags=["auth"])
bearer_scheme = HTTPBearer(auto_error=False)
api_key_scheme = APIKeyHeader(name="X-API-Key", auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
    api_key: str | None = Depends(api_key_scheme),
) -> dict | None:
    """Dependency: Extract and validate user from Bearer JWT or `X-API-Key` header."""
    if credentials:
        token = credentials.credentials
        payload = decode_access_token(token)
        if payload and "sub" in payload:
            user = await get_user_by_id(payload["sub"])
            if user:
                return user
    if api_key:
        return await authenticate_api_key(api_key)
    return None


async def require_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
    api_key: str | None = Depends(api_key_scheme),
) -> dict:
    """Dependency: Require an authenticated user (JWT or `X-API-Key` with valid scope)."""
    user = await get_current_user(credentials, api_key)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token is missing, invalid, or expired.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    scopes = user.get("_api_key_scopes")
    if isinstance(scopes, list):
        required_scope = "read" if request.method.upper() in ("GET", "HEAD", "OPTIONS") else "write"
        if required_scope not in scopes:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"API key lacks required '{required_scope}' scope.",
            )
    return user


async def require_job_owner(job_id: str, current_user: dict) -> dict:
    """Fetch job or raise 404, and enforce strict per-user ownership (403)."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    if job.get("user_id") != current_user.get("user_id"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: You do not own this recording.")
    return job


async def resolve_authorized_job(
    job_id: str,
    *,
    allow_share_token: bool = True,
    allow_stream_token: bool = False,
    token: str | None = None,
    stream_token: str | None = None,
    require_scope: str = "read",
    share_token: str | None = None,
    credentials: HTTPAuthorizationCredentials | None = None,
    api_key: str | None = None,
) -> dict:
    """Resolve and authorize a job via Bearer JWT, `X-API-Key`, `?stream_token=st_...`, or `?share_token=`. Main JWTs in URL `?token=` are always rejected."""
    if token is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Main authentication token is not allowed in URL query parameters.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if stream_token is not None and not allow_stream_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Stream tokens are only accepted on media endpoints.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")

    if allow_share_token and share_token and job.get("share_token") and share_token == job.get("share_token"):
        return job

    user: dict | None = None
    if allow_stream_token and stream_token:
        st_doc = await validate_stream_token(
            stream_token,
            expected_scope="media",
            job_id=job_id,
        )
        if st_doc:
            user = await get_user_by_id(st_doc["user_id"])
    elif api_key:
        user = await authenticate_api_key(api_key)
    elif credentials:
        payload = decode_access_token(credentials.credentials)
        if payload and "sub" in payload:
            user = await get_user_by_id(payload["sub"])

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token is missing, invalid, or expired.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    scopes = user.get("_api_key_scopes")
    if isinstance(scopes, list) and require_scope not in scopes:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"API key lacks required '{require_scope}' scope.",
        )

    if job.get("user_id") != user.get("user_id"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: You do not own this recording.")
    return job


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


def _client_ip(request: Request) -> str:
    return request.client.host if request.client and request.client.host else "unknown"


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest, request: Request) -> AuthResponse:
    """Authenticate with email and password."""
    check_rate_limit(f"auth_login:{_client_ip(request)}", settings.AUTH_RATE_LIMIT_PER_MIN)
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


@router.post("/stream-token", response_model=StreamTokenResponse)
async def mint_stream_token(
    payload: StreamTokenRequest,
    response: Response,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> StreamTokenResponse:
    """
    Mint a short-lived, scoped capability token (`st_...`) for HTML5 `<audio>`/`<video>`
    Range streaming or single-use Live WebSocket connections without exposing the main JWT in URLs.
    """
    check_rate_limit(
        f"stream_token:{current_user['user_id']}",
        settings.STREAM_TOKEN_RATE_LIMIT_PER_MIN,
    )

    if payload.scope == "media":
        if not payload.job_id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="job_id is required when minting a media stream token.",
            )
        job = await get_job(payload.job_id)
        if job is None or job.get("user_id") != current_user.get("user_id"):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
        ttl = int(settings.STREAM_MEDIA_TOKEN_TTL_SECONDS)
    else:
        if payload.job_id is not None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="job_id must not be set for ws_live stream tokens.",
            )
        scopes = current_user.get("_api_key_scopes")
        if isinstance(scopes, list) and "write" not in scopes:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="API key lacks required 'write' scope.",
            )
        ttl = int(settings.STREAM_WS_TOKEN_TTL_SECONDS)

    raw_token, doc = await create_stream_token(
        user_id=current_user["user_id"],
        scope=payload.scope,
        job_id=payload.job_id,
        ttl_seconds=ttl,
    )
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    response.headers["Referrer-Policy"] = "no-referrer"
    return StreamTokenResponse(
        stream_token=raw_token,
        scope=payload.scope,
        job_id=payload.job_id,
        expires_in_s=ttl,
        single_use=bool(doc["single_use"]),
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
async def login_demo(request: Request) -> AuthResponse:
    """1-Click Evaluator Demo Sign-In with guaranteed seeded recording."""
    check_rate_limit(f"auth_demo:{_client_ip(request)}", settings.AUTH_RATE_LIMIT_PER_MIN)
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

    await ensure_demo_recording(user["user_id"])

    token = create_access_token({"sub": user["user_id"], "email": user["email"]})
    return AuthResponse(
        access_token=token,
        user=UserResponse(**user),
    )
