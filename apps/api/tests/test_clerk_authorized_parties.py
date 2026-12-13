"""Tests for the Clerk authorized-parties (azp) allowlist."""

from __future__ import annotations

import time
from typing import Any
from unittest.mock import MagicMock

import jwt
import pytest
from clerk_backend_api.security.types import (
    AuthenticateRequestOptions,
    TokenVerificationError,
    VerifyTokenOptions,
)
from clerk_backend_api.security.verifytoken import verify_token
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException

from app.core import auth
from app.core.config import ClerkAuthConfigurationError, Settings

PROD_ORIGIN = "https://embediq.example.com"


def make_settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "database_url": "postgresql+psycopg://u:p@localhost:5432/x",
        "clerk_secret_key": "sk_test_placeholder",
    }
    values.update(overrides)
    return Settings(**values)


class TestResolveAuthorizedParties:
    def test_explicit_list_wins_over_cors(self) -> None:
        s = make_settings(
            app_env="production",
            cors_origins="https://cors.example.com",
            clerk_authorized_parties=f"{PROD_ORIGIN}/, https://preview.example.com",
        )
        assert s.resolve_clerk_authorized_parties() == [
            PROD_ORIGIN,
            "https://preview.example.com",
        ]

    def test_json_list_is_accepted(self) -> None:
        s = make_settings(app_env="production", clerk_authorized_parties=f'["{PROD_ORIGIN}"]')
        assert s.resolve_clerk_authorized_parties() == [PROD_ORIGIN]

    def test_falls_back_to_cors_origins(self) -> None:
        s = make_settings(app_env="production", cors_origins=f"{PROD_ORIGIN},http://localhost:3000")
        assert s.resolve_clerk_authorized_parties() == [PROD_ORIGIN]

    def test_wildcards_are_never_authorized(self) -> None:
        s = make_settings(app_env="development", cors_origins="*")
        assert s.resolve_clerk_authorized_parties() is None

    def test_production_fails_closed_without_origin(self) -> None:
        s = make_settings(app_env="production")  # default CORS = localhost only
        with pytest.raises(ClerkAuthConfigurationError):
            s.resolve_clerk_authorized_parties()

    def test_production_rejects_wildcard_only(self) -> None:
        s = make_settings(app_env="production", cors_origins="*", clerk_authorized_parties="*")
        with pytest.raises(ClerkAuthConfigurationError):
            s.resolve_clerk_authorized_parties()

    def test_production_drops_local_origins(self) -> None:
        s = make_settings(
            app_env="production",
            clerk_authorized_parties="http://127.0.0.1:3000,http://[::1]:3000," + PROD_ORIGIN,
        )
        assert s.resolve_clerk_authorized_parties() == [PROD_ORIGIN]

    def test_development_uses_local_defaults(self) -> None:
        s = make_settings(app_env="development")
        parties = s.resolve_clerk_authorized_parties()
        assert parties is not None
        assert "http://localhost:3000" in parties


class TestVerifyClerkToken:
    def _request(self) -> MagicMock:
        request = MagicMock()
        request.headers = {"authorization": "Bearer x"}
        request.url = "https://api.example.com/v1/projects"
        request.method = "GET"
        return request

    def test_passes_allowlist_to_clerk(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(
            auth,
            "get_settings",
            lambda: make_settings(app_env="production", clerk_authorized_parties=PROD_ORIGIN),
        )
        clerk = MagicMock()
        clerk.authenticate_request.return_value = MagicMock(
            is_signed_in=True, payload={"sub": "user_1"}
        )
        assert auth.verify_clerk_token(self._request(), clerk) == {"sub": "user_1"}
        options = clerk.authenticate_request.call_args.args[1]
        assert isinstance(options, AuthenticateRequestOptions)
        assert options.authorized_parties == [PROD_ORIGIN]

    def test_production_misconfig_returns_503_without_calling_clerk(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(auth, "get_settings", lambda: make_settings(app_env="production"))
        clerk = MagicMock()
        with pytest.raises(HTTPException) as exc:
            auth.verify_clerk_token(self._request(), clerk)
        assert exc.value.status_code == 503
        clerk.authenticate_request.assert_not_called()

    def test_signed_out_still_401(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(
            auth,
            "get_settings",
            lambda: make_settings(app_env="production", clerk_authorized_parties=PROD_ORIGIN),
        )
        clerk = MagicMock()
        clerk.authenticate_request.return_value = MagicMock(is_signed_in=False, payload=None)
        with pytest.raises(HTTPException) as exc:
            auth.verify_clerk_token(self._request(), clerk)
        assert exc.value.status_code == 401


@pytest.fixture(scope="module")
def keypair() -> tuple[Any, str]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = (
        key.public_key()
        .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        .decode()
    )
    return key, pem


class TestSdkEnforcesAzp:
    """Confirms the installed clerk-backend-api rejects a token whose azp is not allowed."""

    def _token(self, key: Any, azp: str | None) -> str:
        now = int(time.time())
        claims: dict[str, Any] = {"sub": "user_1", "iat": now, "nbf": now - 5, "exp": now + 60}
        if azp is not None:
            claims["azp"] = azp
        return jwt.encode(claims, key, algorithm="RS256")

    def test_allowed_azp_passes(self, keypair: tuple[Any, str]) -> None:
        key, pem = keypair
        opts = VerifyTokenOptions(jwt_key=pem, authorized_parties=[PROD_ORIGIN])
        assert verify_token(self._token(key, PROD_ORIGIN), opts)["sub"] == "user_1"

    @pytest.mark.parametrize("azp", ["https://evil.example.com", None])
    def test_other_or_missing_azp_rejected(self, keypair: tuple[Any, str], azp: str | None) -> None:
        key, pem = keypair
        opts = VerifyTokenOptions(jwt_key=pem, authorized_parties=[PROD_ORIGIN])
        with pytest.raises(TokenVerificationError):
            verify_token(self._token(key, azp), opts)
