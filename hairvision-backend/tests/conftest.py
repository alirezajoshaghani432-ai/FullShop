"""Test harness: isolated SQLite DB + tmp storage + fresh rate limiter per test."""
import io
import os
import struct
import uuid
import zlib

import pytest

# Configure BEFORE importing the app package.
os.environ.setdefault("DATABASE_URL", "sqlite:///./test_hairvision.db")
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ.setdefault("STORAGE_DIR", "./.storage_test")
os.environ.setdefault("RATE_LIMIT_PER_MINUTE", "100000")
os.environ.setdefault("AUTH_RATE_LIMIT", "100000")
os.environ.setdefault("UPLOAD_RATE_LIMIT", "100000")
os.environ.setdefault("AI_MAX_RETRIES", "1")
os.environ.setdefault("AI_PROVIDER", "none")
os.environ.setdefault("ENV", "test")
os.environ.setdefault("ADMIN_SEED_PASSWORD", "Admin@1234")

from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.db import Base, engine, SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app import models  # noqa: F401,E402
from app.ratelimit import reset_for_tests  # noqa: E402
from app.seed import seed  # noqa: E402


def _png(width: int = 300, height: int = 300) -> bytes:
    """Minimal valid PNG so the header-probe reads real dimensions."""
    def chunk(tag: bytes, payload: bytes) -> bytes:
        c = struct.pack(">I", len(payload)) + tag + payload
        return c + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw = b"".join(b"\x00" + b"\x30\x60\x90" * width for _ in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) +
            chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


@pytest.fixture()
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    reset_for_tests()
    db = SessionLocal()
    seeded = seed(db)
    db.close()
    with TestClient(app) as c:
        c.png_bytes = _png()
        c.seeded_styles = seeded
        yield c
    reset_for_tests()


@pytest.fixture()
def user_tokens(client):
    return _register(client, f"user_{uuid.uuid4().hex[:8]}@test.io", "Test User")


def _register(client, email: str, name: str = "User") -> dict:
    r = client.post("/auth/register", json={"email": email, "password": "Passw0rd1", "display_name": name})
    assert r.status_code == 201, r.text
    return r.json()


def auth_header(tokens: dict) -> dict:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def _admin_headers(client) -> dict:
    r = client.post("/auth/login", json={"email": "admin@hairvision.app", "password": "Admin@1234"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture()
def admin_headers(client):
    return _admin_headers(client)


def upload_photo(client, headers) -> dict:
    r = client.post("/generations/upload", files={"file": ("photo.png", io.BytesIO(client.png_bytes), "image/png")},
                    headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def create_job(client, headers, style_id: str, idem: str | None = None, consent: bool = True):
    body = {"hairstyle_id": style_id, "consent_granted": consent}
    if idem:
        body["idempotency_key"] = idem
    return client.post("/generations", json=body, headers=headers)
