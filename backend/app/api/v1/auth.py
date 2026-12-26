"""
EchoTag — Authentication & User Profile Routes.

Endpoints:
  POST /api/v1/auth/signup  — Register new account
  POST /api/v1/auth/login   — Authenticate existing account
  POST /api/v1/auth/google  — Sign in with a Google ID token
  GET  /api/v1/auth/me      — Get current user profile
  POST /api/v1/auth/demo    — 1-click evaluator login
"""
from __future__ import annotations

import re
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer

from app.api.v1.schemas import (
    AuthResponse,
    GoogleLoginRequest,
    LoginRequest,
    SessionItem,
    SessionListResponse,
    SignUpRequest,
    StreamTokenRequest,
    StreamTokenResponse,
    TotpDisableRequest,
    TotpEnableRequest,
    TotpSetupResponse,
    UpdateProfileRequest,
    UserResponse,
)
from app.core.config import settings
from app.core.google_auth import GoogleKeysUnavailableError, verify_google_id_token
from app.core.logging_config import audit_log
from app.core.rate_limit import check_rate_limit
from app.core.security import (
    build_totp_uri,
    constant_time_equals,
    create_access_token,
    decode_access_token,
    decrypt_secret,
    encrypt_secret,
    generate_recovery_codes,
    generate_totp_secret,
    hash_password,
    hash_recovery_code,
    validate_password_strength,
    verify_password,
    verify_totp_code,
)
from app.models.api_key import authenticate_api_key
from app.models.job import get_job
from app.models.session import (
    create_refresh_session,
    list_active_sessions,
    revoke_all_user_sessions,
    revoke_session_by_id,
    revoke_session_by_raw_token,
    rotate_refresh_session,
)
from app.models.stream_token import create_stream_token, validate_stream_token
from app.models.user import (
    consume_recovery_code,
    create_user,
    disable_totp,
    enable_totp,
    get_user_by_email,
    get_user_by_id,
    is_user_locked_out,
    record_failed_login,
    reset_login_failures,
    set_totp_pending_secret,
    update_user_profile,
)
from app.models.workspace import ROLE_RANK, job_role
from app.services.demo_seed import ensure_demo_recording

router = APIRouter(prefix="/auth", tags=["auth"])
bearer_scheme = HTTPBearer(auto_error=False)
api_key_scheme = APIKeyHeader(name="X-API-Key", auto_error=False)

DEMO_EMAIL = "alex.asthana@echotag.ai"
GENERIC_LOGIN_ERROR = "Invalid email or password."


def _set_auth_cookies(response: Response, refresh_token: str, csrf_token: str) -> None:
    is_prod = (settings.ENVIRONMENT or "").strip().lower() == "production"
    max_age = max(1, int(settings.REFRESH_TOKEN_EXPIRE_DAYS)) * 86400
    response.set_cookie(
        key=settings.REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=max_age,
        httponly=True,
        secure=is_prod,
        samesite="lax",
        path="/api/v1/auth",
    )
    response.set_cookie(
        key=settings.CSRF_COOKIE_NAME,
        value=csrf_token,
        max_age=max_age,
        httponly=False,
        secure=is_prod,
        samesite="lax",
        path="/",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(key=settings.REFRESH_COOKIE_NAME, path="/api/v1/auth")
    response.delete_cookie(key=settings.CSRF_COOKIE_NAME, path="/")


def _require_csrf(request: Request) -> None:
    cookie_csrf = request.cookies.get(settings.CSRF_COOKIE_NAME) or ""
    header_csrf = request.headers.get("X-CSRF-Token") or ""
    if not cookie_csrf or not header_csrf or not constant_time_equals(cookie_csrf, header_csrf):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CSRF validation failed.",
        )


def _sanitize_user_doc(user: dict) -> dict:
    return {
        k: v
        for k, v in user.items()
        if k
        not in (
            "_id",
            "password_hash",
            "totp_secret_encrypted",
            "totp_pending_secret_encrypted",
            "recovery_codes_hashes",
        )
    }


def _client_ip(request: Request) -> str:
    return request.client.host if request.client and request.client.host else "unknown"


def get_owned_resource_or_404(
    doc: dict | None,
    current_user: dict,
    *,
    label: str = "Resource",
) -> dict:
    """Enforce S2 authorization: return uniform 404 when missing or owned by another user."""
    if doc is None or doc.get("user_id") != current_user.get("user_id"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found.")
    return doc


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


async def require_non_demo_user(
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    """Block the shared demo account from outbound URL imports, webhooks, API keys, and integrations."""
    if user.get("is_demo") or user.get("email") == DEMO_EMAIL:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo account cannot configure external integrations or outbound URLs.",
        )
    return user


async def require_job_owner(job_id: str, current_user: dict) -> dict:
    """Fetch job or raise uniform 404 for both missing and non-owned recordings (S2)."""
    job = await get_job(job_id)
    return get_owned_resource_or_404(job, current_user, label="Job")


async def require_job_role(job_id: str, current_user: dict, minimum: Literal["viewer", "editor"] = "viewer") -> dict:
    """
    Fetch a recording that belongs to the user or is shared with them through a workspace.
    404 when they can't see it at all, 403 when they can see it but their role is too low.
    The returned job carries their role as `access_role`.
    """
    job = await get_job(job_id)
    role = await job_role(job, current_user.get("user_id") or "") if job else None
    if job is None or role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    if ROLE_RANK[role] < ROLE_RANK[minimum]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can view this recording but not change it. Ask a workspace owner for the editor role.",
        )
    job["access_role"] = role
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

    if allow_share_token and share_token:
        job = await get_job(job_id)
        if job and job.get("share_token") and constant_time_equals(share_token, str(job.get("share_token"))):
            return job
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")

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

    return await require_job_role(job_id, user)


async def _issue_session_response(
    response: Response,
    request: Request,
    user: dict,
) -> AuthResponse:
    safe_user = _sanitize_user_doc(user)
    ua = request.headers.get("user-agent", "")
    ip = _client_ip(request)
    refresh_tok, _ = await create_refresh_session(
        safe_user["user_id"],
        user_agent=ua,
        ip_address=ip,
    )
    csrf_tok = secrets.token_urlsafe(24)
    _set_auth_cookies(response, refresh_tok, csrf_tok)
    access_tok = create_access_token({"sub": safe_user["user_id"], "email": safe_user["email"]})
    response.headers["Cache-Control"] = "no-store"
    return AuthResponse(
        access_token=access_tok,
        csrf_token=csrf_tok,
        user=UserResponse(**safe_user),
    )


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def signup(payload: SignUpRequest, request: Request, response: Response) -> AuthResponse:
    """Create a new user account, bind a rotating refresh cookie, and return a short-lived access token."""
    check_rate_limit(f"auth_signup:{_client_ip(request)}", settings.AUTH_RATE_LIMIT_PER_MIN)
    email = payload.email.strip().lower()
    if not re.match(r"[^@]+@[^@]+\.[^@]+", email):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please provide a valid email address.",
        )

    pw_err = validate_password_strength(payload.password)
    if pw_err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=pw_err,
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
    audit_log("auth.signup", user_id=user["user_id"], ip=_client_ip(request))
    return await _issue_session_response(response, request, user)


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest, request: Request, response: Response) -> AuthResponse:
    """Authenticate with email, password, and optional TOTP/recovery code using generic errors and lockout."""
    check_rate_limit(f"auth_login:{_client_ip(request)}", settings.AUTH_RATE_LIMIT_PER_MIN)
    email = payload.email.strip().lower()
    user = await get_user_by_email(email)

    locked, retry_after = is_user_locked_out(user)
    if locked:
        audit_log("auth.lockout", user_id=(user or {}).get("user_id"), ip=_client_ip(request), outcome="blocked")
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Try again in {retry_after} seconds.",
            headers={"Retry-After": str(retry_after)},
        )

    pw_ok = verify_password(payload.password, (user or {}).get("password_hash", ""))
    if not user or not pw_ok:
        if user:
            is_now_locked, lock_retry = await record_failed_login(
                email,
                threshold=settings.LOGIN_LOCKOUT_THRESHOLD,
                lockout_seconds=settings.LOGIN_LOCKOUT_SECONDS,
            )
            if is_now_locked:
                # Clear generic failure first; subsequent logins return 429 with Retry-After,
                # or let failed attempt count stay recorded while keeping non-enumeration on wrong pw.
                _ = lock_retry
        audit_log("auth.login_failed", user_id=(user or {}).get("user_id"), ip=_client_ip(request), outcome="denied")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=GENERIC_LOGIN_ERROR,
        )

    if settings.ENABLE_TOTP and user.get("totp_enabled"):
        code = (payload.totp_code or "").strip()
        secret = decrypt_secret(user.get("totp_secret_encrypted") or "")
        totp_valid = bool(secret and verify_totp_code(secret, code))
        if not totp_valid and code:
            totp_valid = await consume_recovery_code(user["user_id"], hash_recovery_code(code))
        if not totp_valid:
            await record_failed_login(
                email,
                threshold=settings.LOGIN_LOCKOUT_THRESHOLD,
                lockout_seconds=settings.LOGIN_LOCKOUT_SECONDS,
            )
            audit_log("auth.totp_failed", user_id=user["user_id"], ip=_client_ip(request), outcome="denied")
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=GENERIC_LOGIN_ERROR,
            )

    await reset_login_failures(user["user_id"])
    audit_log("auth.login", user_id=user["user_id"], ip=_client_ip(request))
    return await _issue_session_response(response, request, user)


@router.post("/google", response_model=AuthResponse)
async def login_google(payload: GoogleLoginRequest, request: Request, response: Response) -> AuthResponse:
    """Sign in with a Google ID token, creating the account on first use. Off unless GOOGLE_CLIENT_ID is set."""
    check_rate_limit(f"auth_google:{_client_ip(request)}", settings.AUTH_RATE_LIMIT_PER_MIN)
    if not settings.GOOGLE_CLIENT_ID.strip():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in is not set up on this server.",
        )

    try:
        claims = await run_in_threadpool(verify_google_id_token, payload.id_token, settings.GOOGLE_CLIENT_ID.strip())
    except GoogleKeysUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not reach Google to check your sign-in. Please try again.",
        ) from exc
    if claims is None:
        audit_log("auth.google_failed", ip=_client_ip(request), outcome="denied")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google sign-in could not be verified. Please try again.",
        )

    email = claims["email"].strip().lower()
    user = await get_user_by_email(email)
    if user and settings.ENABLE_TOTP and user.get("totp_enabled"):
        # Google must not become a way around the account's second factor.
        audit_log("auth.google_failed", user_id=user["user_id"], ip=_client_ip(request), outcome="denied")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account uses two-step codes. Please sign in with your password and code.",
        )
    if not user:
        name = str(claims.get("name") or "").strip()[:120] or email.split("@")[0].capitalize()
        # The account needs a hash, but nobody knows this password, so only Google can open it.
        user = await create_user(email=email, password_hash=hash_password(secrets.token_urlsafe(32)), name=name)
        audit_log("auth.signup", user_id=user["user_id"], ip=_client_ip(request), detail="google")

    audit_log("auth.login", user_id=user["user_id"], ip=_client_ip(request), detail="google")
    return await _issue_session_response(response, request, user)


@router.post("/refresh", response_model=AuthResponse)
async def refresh_session(request: Request, response: Response) -> AuthResponse:
    """Rotate HttpOnly refresh cookie (with CSRF double-submit & reuse detection) for a fresh access JWT."""
    check_rate_limit(f"auth_refresh:{_client_ip(request)}", settings.AUTH_RATE_LIMIT_PER_MIN * 2)
    _require_csrf(request)
    raw_refresh = request.cookies.get(settings.REFRESH_COOKIE_NAME)
    if not raw_refresh:
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh session expired or missing.",
        )

    new_raw, session_doc, err = await rotate_refresh_session(
        raw_refresh,
        user_agent=request.headers.get("user-agent", ""),
        ip_address=_client_ip(request),
    )
    if err or not new_raw or not session_doc:
        _clear_auth_cookies(response)
        audit_log("auth.refresh_rejected", ip=_client_ip(request), outcome="denied", detail=str(err or "invalid"))
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh session revoked or expired.",
        )

    user = await get_user_by_id(session_doc["user_id"])
    if not user:
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account unavailable.",
        )

    csrf_tok = secrets.token_urlsafe(24)
    _set_auth_cookies(response, new_raw, csrf_tok)
    access_tok = create_access_token({"sub": user["user_id"], "email": user["email"]})
    response.headers["Cache-Control"] = "no-store"
    return AuthResponse(
        access_token=access_tok,
        csrf_token=csrf_tok,
        user=UserResponse(**_sanitize_user_doc(user)),
    )


@router.post("/logout")
async def logout(request: Request, response: Response) -> dict:
    """Revoke current refresh session and clear authentication cookies."""
    raw_refresh = request.cookies.get(settings.REFRESH_COOKIE_NAME)
    if raw_refresh:
        _require_csrf(request)
        await revoke_session_by_raw_token(raw_refresh)
    _clear_auth_cookies(response)
    return {"status": "ok", "message": "Signed out."}


@router.post("/logout-all")
async def logout_everywhere(
    response: Response,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    """Revoke all active refresh sessions for the authenticated user ("Sign out everywhere")."""
    revoked_count = await revoke_all_user_sessions(user["user_id"], reason="logout_all")
    _clear_auth_cookies(response)
    audit_log("auth.logout_all", user_id=user["user_id"], revoked_sessions=revoked_count)
    return {"status": "ok", "revoked_sessions": revoked_count}


@router.get("/sessions", response_model=SessionListResponse)
async def get_sessions(
    user: dict = Depends(require_current_user),  # noqa: B008
) -> SessionListResponse:
    """List active refresh sessions for the current user (never returns token hashes)."""
    items = await list_active_sessions(user["user_id"])
    return SessionListResponse(sessions=[SessionItem(**s) for s in items])


@router.delete("/sessions/{session_id}")
async def terminate_session(
    session_id: str,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    """Revoke an active refresh session family owned by the current user."""
    ok = await revoke_session_by_id(user["user_id"], session_id)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    return {"status": "revoked", "session_id": session_id}


@router.post("/totp/setup", response_model=TotpSetupResponse)
async def totp_setup(
    user: dict = Depends(require_current_user),  # noqa: B008
) -> TotpSetupResponse:
    """Begin TOTP 2FA setup by generating a pending secret and single-use recovery codes."""
    if not settings.ENABLE_TOTP:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="TOTP two-factor authentication is disabled.")
    secret = generate_totp_secret()
    codes = generate_recovery_codes(6)
    await set_totp_pending_secret(
        user["user_id"],
        pending_secret_encrypted=encrypt_secret(secret),
        recovery_hashes=[hash_recovery_code(c) for c in codes],
    )
    return TotpSetupResponse(
        secret=secret,
        otpauth_uri=build_totp_uri(secret, user["email"]),
        recovery_codes=codes,
    )


@router.post("/totp/enable")
async def totp_enable(
    payload: TotpEnableRequest,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    """Verify a TOTP code against the pending setup secret and activate 2FA."""
    if not settings.ENABLE_TOTP:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="TOTP two-factor authentication is disabled.")
    full_user = await get_user_by_email(user["email"])
    pending_enc = (full_user or {}).get("totp_pending_secret_encrypted") or ""
    secret = decrypt_secret(pending_enc)
    if not secret or not verify_totp_code(secret, payload.code):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid TOTP verification code.")
    await enable_totp(user["user_id"], encrypt_secret(secret))
    audit_log("auth.totp_enabled", user_id=user["user_id"])
    return {"status": "enabled", "totp_enabled": True}


@router.post("/totp/disable")
async def totp_disable(
    payload: TotpDisableRequest,
    user: dict = Depends(require_current_user),  # noqa: B008
) -> dict:
    """Verify the user's password and disable TOTP 2FA."""
    if not settings.ENABLE_TOTP:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="TOTP two-factor authentication is disabled.")
    full_user = await get_user_by_email(user["email"])
    if not full_user or not verify_password(payload.password, full_user.get("password_hash", "")):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=GENERIC_LOGIN_ERROR)
    await disable_totp(user["user_id"])
    audit_log("auth.totp_disabled", user_id=user["user_id"])
    return {"status": "disabled", "totp_enabled": False}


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
        await require_job_role(payload.job_id, current_user)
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
async def login_demo(request: Request, response: Response) -> AuthResponse:
    """1-Click Evaluator Demo Sign-In with isolated demo flag and seeded recording."""
    check_rate_limit(f"auth_demo:{_client_ip(request)}", settings.AUTH_RATE_LIMIT_PER_MIN)
    user = await get_user_by_email(DEMO_EMAIL)
    if not user:
        p_hash = hash_password("EchoTagDemo2026!")
        user = await create_user(
            email=DEMO_EMAIL,
            password_hash=p_hash,
            name="Alex Asthana",
            tier="Pro Studio",
            is_demo=True,
        )
    else:
        if not user.get("is_demo"):
            user = await update_user_profile(user["user_id"], {"is_demo": True}) or user
        user = _sanitize_user_doc(user)

    await ensure_demo_recording(user["user_id"])
    return await _issue_session_response(response, request, user)
