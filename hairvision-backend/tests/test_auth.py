"""Acceptance scenarios: auth, refresh rotation, rate limits, registration bonus."""
import uuid

from tests.conftest import _register, _admin_headers


def test_register_login_me(client):
    email = f"{uuid.uuid4().hex[:8]}@test.io"
    tokens = _register(client, email)
    r = client.get("/auth/me", headers={"Authorization": f"Bearer {tokens['access_token']}"})
    assert r.status_code == 200
    me = r.json()
    assert me["email"] == email
    # registration bonus granted exactly once
    assert me["credits"] == 3


def test_duplicate_email_conflict(client):
    _register(client, "dup@test.io")
    r = client.post("/auth/register", json={"email": "dup@test.io", "password": "Passw0rd1", "display_name": "X"})
    assert r.status_code == 409


def test_weak_password_rejected(client):
    r = client.post("/auth/register", json={"email": "weak@test.io", "password": "abcdefgh", "display_name": "X"})
    assert r.status_code == 422


def test_login_wrong_password(client):
    _register(client, "pw@test.io")
    r = client.post("/auth/login", json={"email": "pw@test.io", "password": "WrongPass1"})
    assert r.status_code == 401


def test_refresh_rotation_replay_revokes_chain(client):
    tokens = _register(client, "rot@test.io")
    r1 = client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r1.status_code == 200
    # replaying the ALREADY-ROTATED token must fail and kill the whole chain
    r2 = client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r2.status_code == 401
    # even a fresh token from r1 is now dead (chain revoked)
    r3 = client.post("/auth/refresh", json={"refresh_token": r1.json()["refresh_token"]})
    assert r3.status_code == 401


def test_suspended_account_cannot_login(client):
    tokens = _register(client, "sus@test.io")
    admin = _admin_headers(client)
    uid = client.get("/auth/me", headers={"Authorization": f"Bearer {tokens['access_token']}"}).json()["id"]
    r = client.put(f"/admin/users/{uid}/status", json={"status": "suspended"}, headers=admin)
    assert r.status_code == 200
    r = client.post("/auth/login", json={"email": "sus@test.io", "password": "Passw0rd1"})
    assert r.status_code == 403


def test_admin_endpoints_reject_regular_users(client, user_tokens):
    r = client.get("/admin/stats", headers={"Authorization": f"Bearer {user_tokens['access_token']}"})
    assert r.status_code == 403


def test_account_deletion(client, user_tokens):
    h = {"Authorization": f"Bearer {user_tokens['access_token']}"}
    r = client.delete("/account", headers=h)
    assert r.status_code == 200
    # token can no longer be used (soft-deleted account)
    r = client.get("/auth/me", headers=h)
    assert r.status_code == 401
