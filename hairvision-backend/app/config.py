"""HairVision backend configuration — environment-driven, no secrets in code."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "HairVision API"
    env: str = "dev"  # dev | staging | prod

    # --- database (PostgreSQL in prod; SQLite keeps dev/tests dependency-free) ---
    database_url: str = "sqlite:///./hairvision.db"

    # --- redis (cache, rate limiting, celery broker in prod) ---
    redis_url: str = "redis://localhost:6379/0"

    # --- security ---
    jwt_secret: str = "dev-only-change-me"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    password_pbkdf2_iterations: int = 120_000

    # --- uploads & images ---
    storage_dir: str = "./storage"           # LocalStorage (dev/tests); S3-compatible in prod
    storage_backend: str = "local"           # local | s3
    s3_endpoint_url: str | None = None
    s3_bucket: str = "hairvision-media"
    s3_region: str = "us-east-1"
    s3_presign_secret: str = "dev-presign-secret"
    max_upload_mb: int = 8
    allowed_image_mime: tuple[str, ...] = ("image/jpeg", "image/png", "image/webp")
    min_image_dimension: int = 256

    # --- AI provider (credentials NEVER reach clients) ---
    ai_provider: str = "none"                # none | http
    ai_base_url: str | None = None
    ai_api_key: str | None = None
    ai_model: str = "image-edit-2"
    ai_timeout_seconds: int = 120
    ai_max_retries: int = 3
    ai_retry_backoff_seconds: int = 30

    # --- business rules (admin-overridable via CMS config) ---
    generation_cost_credits: int = 1
    registration_bonus_credits: int = 3
    free_monthly_credits: int = 5
    pro_monthly_credits: int = 60
    scan_retention_days: int = 30

    # --- ops ---
    rate_limit_per_minute: int = 120
    auth_rate_limit: int = 6
    upload_rate_limit: int = 20
    cors_origins: str = "http://localhost:8080,http://localhost:3000"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
