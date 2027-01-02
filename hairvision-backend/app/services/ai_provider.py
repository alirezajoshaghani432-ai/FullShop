"""AI provider abstraction (Master Prompt 04 §14).
Providers are selected server-side; credentials NEVER reach any client.
Switching providers requires only configuration — no client or pipeline changes."""
import json
from abc import ABC, abstractmethod

import os

import httpx
from sqlalchemy import select

from ..config import settings
from ..models import GenerationJob


class ProviderError(Exception):
    """Transient provider failure — the job should be retried with backoff."""


class ProviderNotConfigured(ProviderError):
    """No provider configured — honest, visible failure; nothing is faked."""


class AiProvider(ABC):
    name: str = "abstract"

    @abstractmethod
    def submit(self, job: GenerationJob, image_bytes: bytes, mime: str) -> str:
        """Create a remote transformation task; returns provider reference."""

    @abstractmethod
    def poll(self, provider_ref: str) -> tuple[str, str | None]:
        """Returns (status, result_url|None). status: queued|processing|succeeded|failed."""


class NotConfiguredProvider(AiProvider):
    """Default when no provider is configured: every submit fails honestly."""
    name = "none"

    def submit(self, job: GenerationJob, image_bytes: bytes, mime: str) -> str:
        raise ProviderNotConfigured(
            "AI provider is not configured on the backend — generation unavailable until keys are set"
        )

    def poll(self, provider_ref: str) -> tuple[str, str | None]:
        raise ProviderNotConfigured("AI provider is not configured")


class HttpAiProvider(AiProvider):
    """OpenAPI-compatible image-edit provider (e.g. internal AI gateway).
    Cost tracking is recorded per job by the pipeline from provider usage data."""
    name = "http"

    def __init__(self, base_url: str, api_key: str, model: str, timeout: int):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model
        self.timeout = timeout

    def submit(self, job: GenerationJob, image_bytes: bytes, mime: str) -> str:
        try:
            resp = httpx.post(
                f"{self.base_url}/edits",
                headers={"Authorization": f"Bearer {self.api_key}"},
                json={
                    "model": self.model,
                    "hairstyle_id": job.hairstyle_id,
                    "hair_color_id": job.hair_color_id,
                    "image_base64": __import__("base64").b64encode(image_bytes).decode(),
                    "mime": mime,
                },
                timeout=self.timeout,
            )
        except httpx.HTTPError as e:
            raise ProviderError(f"provider unreachable: {e}") from e
        if resp.status_code >= 500 or resp.status_code == 429:
            raise ProviderError(f"provider transient failure: HTTP {resp.status_code}")
        if resp.status_code >= 400:
            raise ProviderError(f"provider rejected job: HTTP {resp.status_code}")
        data = resp.json()
        ref = data.get("task_id")
        if not ref:
            raise ProviderError("provider response missing task_id")
        return ref

    def poll(self, provider_ref: str) -> tuple[str, str | None]:
        try:
            resp = httpx.get(
                f"{self.base_url}/tasks/{provider_ref}",
                headers={"Authorization": f"Bearer {self.api_key}"},
                timeout=self.timeout,
            )
        except httpx.HTTPError as e:
            raise ProviderError(f"provider unreachable: {e}") from e
        if resp.status_code >= 500 or resp.status_code == 429:
            raise ProviderError(f"provider transient failure: HTTP {resp.status_code}")
        if resp.status_code >= 400:
            raise ProviderError(f"provider task error: HTTP {resp.status_code}")
        data = resp.json()
        status = data.get("status", "queued")
        return status, data.get("result_url")


def get_provider_chain(db, fallback_factory=None) -> list[tuple[str, AiProvider]]:
    """Registry-driven chain (Master Prompt §9): enabled providers ordered by priority.
    API keys are resolved from env by NAME at call time — secrets never live in the DB.
    Falls back to the env-configured provider when the registry is empty."""
    from ..models import AIProvider
    chain: list[tuple[str, AiProvider]] = []
    try:
        rows = db.execute(
            select(AIProvider).where(AIProvider.enabled.is_(True)).order_by(AIProvider.priority)
        ).scalars().all()
    except Exception:
        rows = []
    for p in rows:
        key = os.getenv(p.api_key_env, "") if p.api_key_env else ""
        if p.kind == "http":
            chain.append((p.name, HttpAiProvider(p.base_url, key, p.model, p.timeout_s)))
    if not chain:
        envp = get_provider()
        chain = [(envp.name, envp)]
    return chain


def get_provider() -> AiProvider:
    """Single construction point — swap providers via environment, zero client impact."""
    if settings.ai_provider == "http" and settings.ai_base_url and settings.ai_api_key:
        return HttpAiProvider(settings.ai_base_url, settings.ai_api_key, settings.ai_model, settings.ai_timeout_seconds)
    return NotConfiguredProvider()


def get_provider_chain(db, fallback_factory=None) -> list[tuple[str, AiProvider]]:
    """Registry-driven chain (Master Prompt §9): enabled providers ordered by priority.
    API keys are resolved from env by NAME at call time — secrets never live in the DB.
    Falls back to the env-configured provider when the registry is empty."""
    from ..models import AIProvider
    chain: list[tuple[str, AiProvider]] = []
    try:
        rows = db.execute(
            select(AIProvider).where(AIProvider.enabled.is_(True)).order_by(AIProvider.priority)
        ).scalars().all()
    except Exception:
        rows = []
    for p in rows:
        key = os.getenv(p.api_key_env, "") if p.api_key_env else ""
        if p.kind == "http":
            chain.append((p.name, HttpAiProvider(p.base_url, key, p.model, p.timeout_s)))
    if not chain:
        envp = (fallback_factory or get_provider)()
        chain = [(envp.name, envp)]
    return chain


def provider_by_name(db, name: str, fallback_factory=None) -> AiProvider | None:
    """Resolve the provider that owns an in-flight job reference (survives restarts)."""
    if name is None:
        return None
    for pname, provider in get_provider_chain(db, fallback_factory):
        if pname == name:
            return provider
    return None
