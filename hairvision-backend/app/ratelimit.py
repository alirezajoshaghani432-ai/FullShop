"""In-memory token-bucket rate limiter (per client + route class).
Production: swap the store for Redis — same interface (see README)."""
import time

from fastapi import HTTPException, Request, status

from .config import settings

_buckets: dict[str, tuple[float, float]] = {}  # key -> (tokens, last_refill_ts)


def _take(key: str, limit: int, refill_per_sec: float) -> bool:
    now = time.monotonic()
    tokens, last = _buckets.get(key, (float(limit), now))
    tokens = min(float(limit), tokens + (now - last) * refill_per_sec)
    if tokens < 1.0:
        _buckets[key] = (tokens, now)
        return False
    _buckets[key] = (tokens - 1.0, now)
    return True


def enforce(request: Request, limit: int | None = None, class_name: str = "default"):
    """Raise 429 when the bucket for (client, class) is exhausted."""
    limit = limit or settings.rate_limit_per_minute
    client = request.client.host if request.client else "unknown"
    if not _take(f"{class_name}:{client}", limit, limit / 60.0):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "rate limit exceeded — slow down")


def reset_for_tests() -> None:
    _buckets.clear()
