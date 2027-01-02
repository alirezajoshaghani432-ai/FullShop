"""Catalog + personalized recommendations from real data (SCENARIO 1, 7)."""


def test_catalog_paged_and_search(client):
    r = client.get("/hairstyles?page=1&limit=8")
    assert r.status_code == 200
    page = r.json()
    assert page["total"] == client.seeded_styles
    assert len(page["items"]) == 8

    r = client.get("/hairstyles?q=fade")
    names = [i["name"]["en"] for i in r.json()["items"]]
    assert any("Fade" in n for n in names)

    r = client.get("/hairstyles?gender=w")
    assert all(i["gender"] == "w" for i in r.json()["items"])


def test_favorites_flow(client, user_tokens):
    h = {"Authorization": f"Bearer {user_tokens['access_token']}"}
    style_id = client.get("/hairstyles").json()["items"][0]["id"]
    assert client.post(f"/favorites/{style_id}", headers=h).status_code == 200
    favs = client.get("/favorites", headers=h).json()
    assert len(favs) == 1 and favs[0]["id"] == style_id
    assert client.delete(f"/favorites/{style_id}", headers=h).status_code == 200
    assert client.get("/favorites", headers=h).json() == []


def test_recommendations_from_real_data(client, user_tokens):
    h = {"Authorization": f"Bearer {user_tokens['access_token']}"}
    fade = client.get("/hairstyles?q=Classic Fade").json()["items"][0]
    client.post(f"/favorites/{fade['id']}", headers=h)
    r = client.get("/recommendations", headers=h)
    assert r.status_code == 200
    body = r.json()
    assert body["basis"] == "personalized"
    assert 0 < len(body["items"]) <= 12
    # favorites are never re-recommended as new items
    assert fade["id"] not in [i["id"] for i in body["items"]]
    # anonymous recommendations fall back to global popularity
    r = client.get("/recommendations")
    assert r.json()["basis"] == "global_popularity"


def test_admin_creates_hairstyle_visible_in_app(client, admin_headers):
    """SCENARIO 7 — admin adds a hairstyle, the app catalog sees it after publish."""
    r = client.post("/admin/hairstyles", headers=admin_headers, json={
        "name": {"en": "Mullet Pro", "fa": "مولت پرو"},
        "gender": "u", "length": "medium", "popularity": 65, "featured": True,
    })
    assert r.status_code == 201
    new_id = r.json()["id"]
    r = client.get("/hairstyles?q=Mullet")
    assert [i["id"] for i in r.json()["items"]] == [new_id]
    # soft-deleted styles disappear from the app
    assert client.delete(f"/admin/hairstyles/{new_id}", headers=admin_headers).status_code == 200
    assert client.get("/hairstyles?q=Mullet").json()["items"] == []


def test_premium_style_hidden_rules_enforced(client, admin_headers, user_tokens):
    r = client.post("/admin/hairstyles", headers=admin_headers, json={
        "name": {"en": "VIP Style"}, "gender": "u", "length": "long", "premium_only": True,
    })
    vip_id = r.json()["id"]
    h = {"Authorization": f"Bearer {user_tokens['access_token']}"}
    client.post("/generations/upload", files={"file": ("p.png", __import__("io").BytesIO(client.png_bytes), "image/png")}, headers=h)
    body = {"hairstyle_id": vip_id, "consent_granted": True}
    r = client.post("/generations", json=body, headers=h)
    # free plan cannot generate a premium-only style
    assert r.status_code == 422
