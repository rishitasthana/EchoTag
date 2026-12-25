"""
EchoTag — Google ID token verification for Google sign-in.

Only Google's public keys and our public client ID are needed. No client secret is involved.
"""
from __future__ import annotations

from typing import Any

import jwt
from jwt import PyJWKClient, PyJWKClientConnectionError

GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ["accounts.google.com", "https://accounts.google.com"]

_jwks_client = PyJWKClient(GOOGLE_CERTS_URL, cache_keys=True, timeout=10)


class GoogleKeysUnavailableError(Exception):
    """Google's public keys could not be downloaded, so no token can be checked right now."""


def verify_google_id_token(id_token: str, client_id: str) -> dict[str, Any] | None:
    """Return the claims of a genuine, unexpired token issued for `client_id` with a verified email, else None."""
    try:
        signing_key = _jwks_client.get_signing_key_from_jwt(id_token)
        claims = jwt.decode(
            id_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=client_id,
            issuer=GOOGLE_ISSUERS,
            leeway=30,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except PyJWKClientConnectionError as exc:
        raise GoogleKeysUnavailableError from exc
    except jwt.PyJWTError:
        return None
    if claims.get("email_verified") is not True or not isinstance(claims.get("email"), str) or not claims["email"]:
        return None
    return claims
