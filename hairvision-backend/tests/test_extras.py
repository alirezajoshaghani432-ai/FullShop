"""Phase 6 — collections, translations, coupons, tickets, AI provider registry, granular roles."""
import uuid
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import User
from app.security import hash_password
from tests.conftest import _register, auth_header


def _staff_with_role(email_prefix: str, roles: list) -> dict:
    """Insert a staff user with specific roles directly (RBAC fixtures)."""
    with SessionLocal() as db:
        email = f"{email_prefix}_{uuid.uuid4().hex[:6]}@staff.io"
        u = User(email=email, password_hash=hash_password("Passw0rd1"),
                 display_name=email_prefix, is_staff=True, roles=roles)
        db.add(u)
        db.commit()
        return {"email": email, "password": "Passw0rd1"}


def _login(client, email, password):
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return auth_header(r.json())


# ─────────────── collections ───────────────
def test_collection_admin_crud_and_public_feed(client, admin_headers):
    r = client.post("/admin/collections", headers=admin_headers, json={
        "title": {"en": "Trending Waves", "fa": "موج‌های ترند"},
        "subtitle": {"en": "Editor's picks"},
        "tag": "trending", "sort": 1,
        "style_ids": [s["id"] for s in client.get("/hairstyles").json()["items"][:3]],
    })
    assert r.status_code == 201, r.text
    cid = r.json()["id"]

    feed = client.get("/collections").json()
    assert len(feed) == 1 and feed[0]["title"] == "Trending Waves"
    assert len(feed[0]["styles"]) == 3
    assert feed[0]["styles"][0]["name"]

    r = client.put(f"/admin/collections/{cid}", headers=admin_headers, json={"enabled": False})
    assert r.status_code == 200
    assert client.get("/collections").json() == []
    assert client.get(f"/collections/{cid}").status_code == 404

    detail = client.get(f"/collections/{cid}?lang=fa", headers=admin_headers)  # admin fetch disabled → 404 path
    assert detail.status_code == 404


def test_collection_content_manager_role(client):
    content = _login(client, **_staff_with_role("content_mgr", ["content"]))
    r = client.post("/admin/collections", headers=content, json={"title": {"en": "Summer"}, "sort": 2})
    assert r.status_code == 201
    # finance role must NOT manage content
    finance = _login(client, **_staff_with_role("finance_mgr", ["finance"]))
    assert client.post("/admin/collections", headers=finance, json={"title": {"en": "X"}}).status_code == 403
    # plain user never passes staff gate
    tok = _register(client, f"u_{uuid.uuid4().hex[:6]}@test.io")
    assert client.get("/admin/collections", headers=auth_header(tok)).status_code == 403


# ─────────────── translations ───────────────
def test_translations_upsert_and_public_fetch(client, admin_headers):
    r = client.put("/admin/translations", headers=admin_headers,
                   json={"lang": "de", "key": "home.hero_title", "value": "Entdecke deinen neuen Look"})
    assert r.status_code == 200
    client.put("/admin/translations", headers=admin_headers,
               json={"lang": "de", "key": "home.hero_title", "value": "Entdecke deinen Style"})
    t = client.get("/translations/de").json()
    assert t["strings"]["home.hero_title"] == "Entdecke deinen Style"
    assert client.get("/translations/fr").json()["count"] == 0


# ─────────────── coupons ───────────────
def test_coupon_redeem_limits(client, admin_headers, user_tokens):
    H = auth_header(user_tokens)
    r = client.post("/admin/coupons", headers=admin_headers,
                    json={"code": "WELCOME50", "credits": 50, "max_redemptions": 10})
    assert r.status_code == 201, r.text

    r = client.post("/billing/coupons/redeem", headers=H, json={"code": "welcome50"})
    assert r.status_code == 200 and r.json()["credits_added"] == 50
    assert r.json()["balance"]["purchased_credits"] == 50

    # per-user limit enforced
    r = client.post("/billing/coupons/redeem", headers=H, json={"code": "WELCOME50"})
    assert r.status_code == 409

    # unknown code
    assert client.post("/billing/coupons/redeem", headers=H, json={"code": "NOPE"}).status_code == 404

    # expired coupon
    past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    client.post("/admin/coupons", headers=admin_headers, json={"code": "OLDIE", "credits": 5, "expires_at": past})
    assert client.post("/billing/coupons/redeem", headers=H, json={"code": "OLDIE"}).status_code == 409

    # finance-only management: content role forbidden
    content = _login(client, **_staff_with_role("content_mgr2", ["content"]))
    assert client.get("/admin/coupons", headers=content).status_code == 403

    # ledger carries the promo entry with after-balance
    ledger = client.get("/billing/credits/ledger", headers=H).json()
    assert any(e["entry_type"] == "promo" for e in ledger)


# ─────────────── support tickets ───────────────
def test_support_ticket_flow(client, admin_headers, user_tokens):
    H = auth_header(user_tokens)
    r = client.post("/support/tickets", headers=H,
                    json={"subject": "Generation failed", "body": "My job failed twice"})
    assert r.status_code == 201
    tid = r.json()["id"]

    mine = client.get("/support/tickets", headers=H).json()
    assert len(mine) == 1 and mine[0]["status"] == "open"

    r = client.post(f"/admin/tickets/{tid}/reply", headers=admin_headers,
                    json={"reply": "Credits were refunded automatically."})
    assert r.status_code == 200 and r.json()["status"] == "answered"
    assert client.get("/admin/tickets?status_filter=answered", headers=admin_headers).json()

    # support role can answer; finance cannot
    support = _login(client, **_staff_with_role("agent1", ["support"]))
    assert client.post(f"/admin/tickets/{tid}/reply", headers=support,
                       json={"reply": "Anytime!", "status": "closed"}).status_code == 200
    finance = _login(client, **_staff_with_role("finance2", ["finance"]))
    assert client.get("/admin/tickets", headers=finance).status_code == 403


# ─────────────── AI provider registry ───────────────
def test_ai_provider_registry_and_honest_health(client, admin_headers):
    r = client.post("/admin/ai-providers", headers=admin_headers, json={
        "name": "gateway-primary", "base_url": "http://127.0.0.1:9/",
        "api_key_env": "AI_GATEWAY_KEY", "priority": 10, "model": "hair-edit-v1",
    })
    assert r.status_code == 201, r.text
    pid = r.json()["id"]

    rows = client.get("/admin/ai-providers", headers=admin_headers).json()
    assert rows[0]["name"] == "gateway-primary" and rows[0]["key_present"] is False

    # honest health probe against a closed port → not ok, with detail
    r = client.post(f"/admin/ai-providers/{pid}/test", headers=admin_headers)
    assert r.status_code == 200 and r.json()["ok"] is False

    # disable + priority reorder
    r = client.put(f"/admin/ai-providers/{pid}", headers=admin_headers,
                   json={"enabled": False, "priority": 200})
    assert r.json()["enabled"] is False

    # only admin/super manage providers
    content = _login(client, **_staff_with_role("content3", ["content"]))
    assert client.get("/admin/ai-providers", headers=content).status_code == 403


def test_provider_chain_fallback_registered_provider(client, admin_headers, user_tokens):
    """A registered (dead-port) provider chain still processes jobs via honest retry → failed+refund.
    Verifies §9 wiring: registry selection, fallback attempt, no silent success."""
    client.post("/admin/ai-providers", headers=admin_headers, json={
        "name": "dead-gateway", "base_url": "http://127.0.0.1:9/", "priority": 1})
    H = auth_header(user_tokens)
    from tests.conftest import create_job, upload_photo
    upload_photo(client, H)
    style_id = client.get("/hairstyles").json()["items"][0]["id"]
    r = create_job(client, H, style_id, idem=uuid.uuid4().hex)
    job_id = r.json()["id"]
    from app.worker import run_generation
    res = run_generation(job_id)
    assert res["status"] == "failed"          # honest failure, no fake success
    bal = client.get("/billing/credits", headers=H).json()
    assert bal["plan_credits_left"] == 3      # refunded fully
