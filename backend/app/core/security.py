"""Verification of Supabase Auth access tokens.

FastAPI never trusts the browser's claims about who the user is. Every request
carries a Supabase access token (a JWT); this module checks:

* the signature, using Supabase's public JWKS (asymmetric ES256/RS256 keys) or,
  for legacy projects only, the shared HS256 secret;
* the issuer ("iss") is this project's Supabase Auth server;
* the audience ("aud") is "authenticated";
* the token has not expired ("exp") and has a subject ("sub");
* the token belongs to a signed-in user, not the anon/service_role key.

The verified identity is just "user X with email Y". The application role
(worker / employer / society admin) is NOT read from the token: it is loaded
from the protected `profiles` table on every request (see api/deps.py).
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import jwt
from jwt import PyJWKClient

from app.core.config import Settings
from app.core.errors import AuthenticationError

ASYMMETRIC_ALGORITHMS = ["ES256", "RS256"]
SYMMETRIC_ALGORITHMS = ["HS256"]

# Given the unverified JWT header, return the key to verify the signature with.
KeyResolver = Callable[[str, dict[str, Any]], Any]


@dataclass(frozen=True)
class AuthenticatedUser:
    """Identity proven by a valid Supabase access token."""

    user_id: uuid.UUID
    email: str | None
    session_id: str | None = None
    claims: dict[str, Any] = field(default_factory=dict, repr=False)


class TokenVerifier:
    def __init__(self, settings: Settings, key_resolver: KeyResolver | None = None) -> None:
        self._settings = settings
        self._jwks_client: PyJWKClient | None = None
        self._key_resolver = key_resolver or self._resolve_key

    def _resolve_key(self, token: str, header: dict[str, Any]) -> Any:
        if header.get("alg") in SYMMETRIC_ALGORITHMS:
            return self._settings.supabase_jwt_secret
        if self._jwks_client is None:
            # Keys are cached in memory; Supabase rotates keys rarely.
            self._jwks_client = PyJWKClient(self._settings.supabase_jwks_url, cache_keys=True, lifespan=600)
        return self._jwks_client.get_signing_key_from_jwt(token).key

    def _allowed_algorithms(self) -> list[str]:
        algorithms = list(ASYMMETRIC_ALGORITHMS)
        if self._settings.supabase_jwt_secret:
            algorithms += SYMMETRIC_ALGORITHMS
        return algorithms

    def verify(self, token: str) -> AuthenticatedUser:
        if not self._settings.supabase_url:
            raise AuthenticationError("Authentication is not configured on the server.", code="auth_not_configured")
        try:
            header = jwt.get_unverified_header(token)
            algorithms = self._allowed_algorithms()
            # Reject "none" and any algorithm we did not opt into BEFORE choosing a
            # key. This blocks algorithm-confusion attacks.
            if header.get("alg") not in algorithms:
                raise AuthenticationError("Your session is not valid. Please log in again.", code="invalid_token")
            key = self._key_resolver(token, header)
            claims = jwt.decode(
                token,
                key=key,
                algorithms=[header["alg"]],
                audience=self._settings.supabase_jwt_audience,
                issuer=self._settings.supabase_issuer,
                options={"require": ["exp", "iat", "sub", "aud", "iss"]},
                leeway=10,
            )
        except AuthenticationError:
            raise
        except jwt.ExpiredSignatureError as exc:
            raise AuthenticationError("Your session has expired. Please log in again.", code="token_expired") from exc
        except (jwt.PyJWTError, ValueError, KeyError) as exc:
            raise AuthenticationError("Your session is not valid. Please log in again.", code="invalid_token") from exc

        # Only real signed-in users. The anon key and service_role key are also
        # JWTs; they must never be accepted as a user session.
        if claims.get("role") != "authenticated" or claims.get("is_anonymous") is True:
            raise AuthenticationError("Your session is not valid. Please log in again.", code="invalid_token")
        try:
            user_id = uuid.UUID(str(claims["sub"]))
        except ValueError as exc:
            raise AuthenticationError("Your session is not valid. Please log in again.", code="invalid_token") from exc

        email = claims.get("email")
        return AuthenticatedUser(
            user_id=user_id,
            email=email.strip().lower() if isinstance(email, str) and email else None,
            session_id=claims.get("session_id"),
            claims=claims,
        )
