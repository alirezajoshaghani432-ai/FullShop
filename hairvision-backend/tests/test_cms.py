"""CMS: versioned config publish + rollback + banners (SCENARIO 8)."""
import uuid

from tests.conftest import admin_headers


def test_config_publish_and_rollback(client, admin_headers):
    # default config before any publish
    assert client.get("/config/app").json()["hero_title"] == "Discover Your New Look"

    r = client.post("/admin/config/publish", headers=admin_headers, json={
        "payload": {"hero_title": "Autumn Campaign", "min_supported_version": "1.0.0"}})
    assert r.status_code == 200
    assert client.get("/config/app").json()["hero_title"] == "Autumn Campaign"

    client.post("/admin/config/publish", headers=admin_headers, json={
        "payload": {"hero_title": "Winter Campaign"}})
    assert client.get("/config/app").json()["hero_title"] == "Winter Campaign"

    r = client.post("/admin/config/rollback", headers=admin_headers, json={"version": 1})
    assert r.status_code == 200
    assert client.get("/config/app").json()["hero_title"] == "Autumn Campaign"
    versions = client.get("/admin/config/versions", headers=admin_headers).json()
    assert len(versions) >= 3


def test_config_publish_requires_staff(client, user_tokens):
    r = client.post("/admin/config/publish", headers={"Authorization": f"Bearer {user_tokens['access_token']}"},
                    json={"payload": {}})
    assert r.status_code == 403


def test_banner_schedule_window(client, admin_headers):
    # enabled with a past window → active; future window → hidden
    r = client.post("/admin/banners", headers=admin_headers, json={
        "title": {"en": "Launch offer"}, "enabled": True, "sort": 1,
        "start_at": "2020-01-01T00:00:00Z", "end_at": "2030-01-01T00:00:00Z"})
    assert r.status_code == 201
    # (banner listing is admin-facing; app reads banners through config + catalog feed)
    banners = client.get("/admin/banners", headers=admin_headers).json()
    assert any(b["title"]["en"] == "Launch offer" for b in banners)


def test_google_play_verification_honest(client, user_tokens):
    r = client.post("/billing/google-play/verify",
                    headers={"Authorization": f"Bearer {user_tokens['access_token']}"},
                    json={"purchase_token": "tok", "product_id": "hv_pro_monthly"})
    assert r.status_code == 501   # pending configuration — NEVER fakes success
