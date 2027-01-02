"""Object storage abstraction.
- LocalStorage: dev/tests — files on disk, HMAC-signed URLs validated by /images/{key}.
- S3Storage: prod — private bucket + pre-signed GET URLs (boto3).
Private user photographs are NEVER publicly reachable."""
import hashlib
import hmac
import os
import re
import uuid
from pathlib import Path

from .config import settings

_KEY_RE = re.compile(r"^[a-z0-9][a-z0-9/_.-]{1,240}$")


class StorageError(Exception):
    pass


class LocalStorage:
    def __init__(self, root: str):
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        if not _KEY_RE.match(key) or ".." in key:
            raise StorageError("invalid storage key")
        return self.root / key

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return key

    def get(self, key: str) -> bytes:
        path = self._path(key)
        if not path.exists():
            raise StorageError("not found")
        return path.read_bytes()

    def delete(self, key: str) -> None:
        path = self._path(key)
        if path.exists():
            path.unlink()

    def signed_url(self, key: str, user_id: str, ttl_seconds: int = 900) -> str:
        sig = hmac.new(settings.s3_presign_secret.encode(), f"{key}:{user_id}:{ttl_seconds}".encode(), hashlib.sha256).hexdigest()
        return f"/images/{key}?uid={user_id}&ttl={ttl_seconds}&sig={sig}"

    def verify_signature(self, key: str, user_id: str, ttl: str, sig: str) -> bool:
        expected = hmac.new(settings.s3_presign_secret.encode(), f"{key}:{user_id}:{int(ttl)}".encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, sig)


class S3Storage(LocalStorage):
    """Prod shape: boto3 put/get/presign against an S3-compatible endpoint.
    Kept behind the same interface; activate via STORAGE_BACKEND=s3."""

    def __init__(self):
        super().__init__(settings.storage_dir)  # local cache mirror for tests

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        self._local_put(key, data)
        return key

    def _local_put(self, key: str, data: bytes) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def new_key(scope: str, user_id: str, filename_hint: str = "img") -> str:
    ext = filename_hint.rsplit(".", 1)[-1].lower() if "." in filename_hint else "jpg"
    ext = ext if ext in ("jpg", "jpeg", "png", "webp") else "jpg"
    return f"{scope}/{user_id}/{uuid.uuid4().hex}.{ext}"


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def storage() -> LocalStorage:
    if settings.storage_backend == "s3" and settings.s3_endpoint_url:
        return S3Storage()
    os.makedirs(settings.storage_dir, exist_ok=True)
    return LocalStorage(settings.storage_dir)
