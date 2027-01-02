"""Security: PBKDF2 password hashing (stdlib, no native deps) + JWT access/refresh
with rotation and revocation. Access tokens are short-lived; refresh chains are
stored per-device and revoked on logout/breach."""
import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from jose import JWTError, jwt

from .config import settings


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    iters = settings.password_pbkdf2_iterations
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), iters).hex()
    return f"pbkdf2_sha256${iters}${salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _algo, iters, salt, digest = stored.split("$")
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(iters)).hex()
        return hmac.compare_digest(candidate, digest)
    except (ValueError, AttributeError):
        return False


def create_access_token(user_id: str, minutes: int | None = None) -> tuple[str, datetime]:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=minutes or settings.access_token_minutes)
    claims = {"sub": user_id, "type": "access", "iat": int(now.timestamp()), "exp": int(exp.timestamp()), "jti": str(uuid.uuid4())}
    return jwt.encode(claims, settings.jwt_secret, algorithm=settings.jwt_algorithm), exp


def decode_token(token: str, expected_type: str = "access") -> dict:
    claims = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    if claims.get("type") != expected_type:
        raise JWTError("wrong token type")
    return claims


def create_refresh_token(user_id: str) -> tuple[str, str, datetime]:
    """Returns (token, jti, expires_at). Caller persists the jti for rotation/revocation."""
    now = datetime.now(timezone.utc)
    exp = now + timedelta(days=settings.refresh_token_days)
    jti = str(uuid.uuid4())
    claims = {"sub": user_id, "type": "refresh", "iat": int(now.timestamp()), "exp": int(exp.timestamp()), "jti": jti}
    return jwt.encode(claims, settings.jwt_secret, algorithm=settings.jwt_algorithm), jti, exp


def presign_key(secret: str, storage_key: str, user_id: str, ttl_seconds: int = 900) -> str:
    """HMAC signature for private image URLs (local stand-in for S3 signed URLs)."""
    msg = f"{storage_key}:{user_id}:{ttl_seconds}".encode()
    return hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()


def verify_presign(secret: str, storage_key: str, user_id: str, ttl: str, signature: str) -> bool:
    try:
        msg = f"{storage_key}:{user_id}:{int(ttl)}".encode()
        expected = hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature)
    except (ValueError, TypeError):
        return False
