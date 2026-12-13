import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Repository root: apps/api/app/core -> parents[4]
REPO_ROOT = Path(__file__).resolve().parents[4]
DEFAULT_LOCAL_CORS_ORIGINS = [
    "http://localhost:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:3001",
]


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env file."""

    model_config = SettingsConfigDict(
        env_file=(".env", str(REPO_ROOT / ".env")),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    database_url: str
    database_connect_timeout: int = 5
    app_env: str = "development"
    log_level: str = "INFO"
    clerk_secret_key: str = ""
    # Origins allowed in the Clerk session token's `azp` claim. Comma-separated or JSON list.
    # When empty, the non-wildcard CORS_ORIGINS are used. See resolve_clerk_authorized_parties.
    clerk_authorized_parties: list[str] | str = []
    ai_provider: Literal["groq", "gemini"] = "groq"
    ai_fallback_provider: Literal["groq", "gemini"] | None = "gemini"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    ai_provider_timeout_seconds: float = Field(default=60.0, gt=0, le=300)
    ai_provider_max_retries: int = Field(default=2, ge=0, le=5)
    ai_retry_base_delay_seconds: float = Field(default=0.25, ge=0, le=5)
    ai_retry_max_delay_seconds: float = Field(default=2.0, gt=0, le=30)
    cors_origins: list[str] | str = DEFAULT_LOCAL_CORS_ORIGINS

    # Object Storage Settings

    storage_backend: str = "local"  # "local", "s3" or "postgres"
    local_storage_path: str = "storage_data"
    s3_endpoint_url: str | None = None
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_bucket_name: str = "ai-embedded-debugger-files"
    s3_region: str = "us-east-1"
    # "path" is required by Neon Object Storage and also works with R2 and MinIO.
    s3_addressing_style: Literal["auto", "path", "virtual"] = "path"
    max_upload_size_mb: int = 10
    # Bounded PostgreSQL storage (STORAGE_BACKEND=postgres): per-file and whole-table caps sized
    # for free database tiers. Larger documents need object storage.
    postgres_storage_max_object_mb: float = Field(default=1.0, gt=0, le=10)
    postgres_storage_max_total_mb: float = Field(default=150.0, gt=0)
    # Escape hatch for hosts with a persistent disk; by default production refuses local storage.
    allow_ephemeral_local_storage: bool = False
    # Maximum number of distinct registered users (one row per Clerk user id). Existing users
    # always keep access; only first-time sign-ins beyond the cap are rejected.
    max_registered_users: int = Field(default=10, ge=1)

    # RAG / Embedding Settings
    embedding_provider: str = "gemini"
    embedding_model: str = "gemini-embedding-001"
    embedding_dimension: int = 3072
    chunk_size: int = 1000
    chunk_overlap: int = 200

    # Abuse & Resource Limits
    max_files_per_project: int = 50
    max_documents_per_project: int = 20
    max_document_pages: int = 500
    max_chunks_per_document: int = 1000

    # Rate Limiting Settings
    rate_limit_enabled: bool = True
    rate_limit_general_requests_per_minute: int = 120
    rate_limit_ai_requests_per_minute: int = 20
    rate_limit_upload_requests_per_minute: int = 30

    # Streaming Timeout Settings
    stream_timeout_seconds: int = 30
    stream_heartbeat_seconds: int = 15

    # Hybrid Retrieval Settings (Phase 11.2)
    rrf_k: int = 60  # Reciprocal Rank Fusion k parameter
    bm25_weight: float = 0.3  # Weight for BM25 scores in hybrid search
    vector_weight: float = 0.7  # Weight for vector scores in hybrid search
    bm25_k1: float = 1.5  # BM25 term frequency saturation parameter
    bm25_b: float = 0.75  # BM25 length normalization parameter

    # Product Analytics Settings
    analytics_enabled: bool = True

    # Monitoring & Observability Settings
    request_id_header_name: str = "X-Request-ID"
    expose_error_details: bool = False

    # Database Connection Pool Settings
    database_pool_size: int = 5
    database_max_overflow: int = 10
    database_pool_recycle: int = 300

    # Feature Flags (Phase 12)
    enable_web_serial_simulation: bool = False
    enable_mock_ai_responses: bool = False
    enable_rag_mock: bool = False
    # Compiler verification must remain disabled in production unless isolated
    # sandbox containers are configured
    enable_remote_compiler_verify: bool = False

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, v: Any) -> Any:
        if isinstance(v, str):
            v_stripped = v.strip()
            if v_stripped.startswith("postgres://"):
                return "postgresql+psycopg://" + v_stripped[len("postgres://") :]
            if v_stripped.startswith("postgresql://") and not v_stripped.startswith("postgresql+"):
                return "postgresql+psycopg://" + v_stripped[len("postgresql://") :]
            return v_stripped
        return v

    @field_validator("ai_provider", mode="before")
    @classmethod
    def normalize_ai_provider(cls, value: Any) -> Any:
        return value.strip().lower() if isinstance(value, str) else value

    @field_validator("ai_fallback_provider", mode="before")
    @classmethod
    def normalize_ai_fallback_provider(cls, value: Any) -> Any:
        if isinstance(value, str):
            value = value.strip().lower()
            return value or None
        return value

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, v: Any) -> list[str]:
        if isinstance(v, str):
            v_stripped = v.strip()
            if not v_stripped:
                return DEFAULT_LOCAL_CORS_ORIGINS
            if v_stripped.startswith("[") and v_stripped.endswith("]"):
                try:
                    parsed = json.loads(v_stripped)
                    if isinstance(parsed, list):
                        return [str(item).strip() for item in parsed if str(item).strip()]
                except Exception:
                    pass
            return [origin.strip() for origin in v_stripped.split(",") if origin.strip()]
        if isinstance(v, list):
            return [str(origin).strip() for origin in v if str(origin).strip()]
        return DEFAULT_LOCAL_CORS_ORIGINS

    @field_validator("clerk_authorized_parties", mode="before")
    @classmethod
    def parse_clerk_authorized_parties(cls, v: Any) -> list[str]:
        if v is None:
            return []
        if isinstance(v, str):
            v_stripped = v.strip()
            if not v_stripped:
                return []
            if v_stripped.startswith("[") and v_stripped.endswith("]"):
                try:
                    parsed = json.loads(v_stripped)
                except ValueError:
                    parsed = None
                if isinstance(parsed, list):
                    return [str(item).strip() for item in parsed if str(item).strip()]
            return [item.strip() for item in v_stripped.split(",") if item.strip()]
        if isinstance(v, list):
            return [str(item).strip() for item in v if str(item).strip()]
        return []

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

    def resolve_clerk_authorized_parties(self) -> list[str] | None:
        """Return the origins accepted in a session token's `azp` claim.

        Order: CLERK_AUTHORIZED_PARTIES, else the non-wildcard CORS_ORIGINS. Wildcards are
        never accepted as authorized parties. In production, localhost origins are dropped and
        an empty result raises ClerkAuthConfigurationError (fail closed). Outside production,
        an empty result returns None, which keeps Clerk's default (no azp check) for local work.
        """
        explicit = _normalize_origins(self.clerk_authorized_parties)
        if explicit:
            parties = explicit
        else:
            cors = self.cors_origins if isinstance(self.cors_origins, list) else []
            parties = _normalize_origins(cors)

        if self.is_production:
            parties = [p for p in parties if not _is_local_origin(p)]
            if not parties:
                raise ClerkAuthConfigurationError(
                    "No Clerk authorized parties configured for production. Set "
                    "CLERK_AUTHORIZED_PARTIES (or a non-local CORS_ORIGINS) to the deployed "
                    "frontend origin."
                )
            return parties
        return parties or None


class ClerkAuthConfigurationError(RuntimeError):
    """Raised when production auth cannot build a safe authorized-parties allowlist."""


_LOCAL_HOSTS = ("localhost", "127.0.0.1", "0.0.0.0", "[::1]")


def _normalize_origins(values: list[str] | str) -> list[str]:
    items = values if isinstance(values, list) else [values]
    result: list[str] = []
    for item in items:
        origin = str(item).strip().rstrip("/")
        if not origin or "*" in origin or origin in result:
            continue
        result.append(origin)
    return result


def _is_local_origin(origin: str) -> bool:
    host = origin.split("://", 1)[-1].split("/", 1)[0].rsplit(":", 1)[0]
    if origin.split("://", 1)[-1].startswith("[::1]"):
        return True
    return host in _LOCAL_HOSTS


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()  # type: ignore[call-arg]
