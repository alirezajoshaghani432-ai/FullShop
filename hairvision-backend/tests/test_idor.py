"""SCENARIO 11 — private photographs cannot be reached by forging requests."""


def test_other_users_job_is_forbidden(client, user_tokens):
    from tests.conftest import auth_header, create_job, upload_photo
    h1 = auth_header(user_tokens)
    upload_photo(client, h1)
    style_id = client.get("/hairstyles").json()["items"][0]["id"]
    job = create_job(client, h1, style_id, idem="idor-1").json()

    other = _register(client, "attacker@test.io")
    h2 = auth_header(other)
    r = client.get(f"/generations/{job['id']}", headers=h2)
    assert r.status_code == 403

    # cannot cancel or delete someone else's job either
    assert client.post(f"/generations/{job['id']}/cancel", headers=h2).status_code == 403
    assert client.delete(f"/generations/{job['id']}", headers=h2).status_code == 403


def _register(client, email):
    r = client.post("/auth/register", json={"email": email, "password": "Passw0rd1", "display_name": "A"})
    assert r.status_code == 201
    return r.json()


def test_image_signature_is_user_bound(client, user_tokens):
    from tests.conftest import upload_photo
    h1 = auth_header(user_tokens)
    up = upload_photo(client, h1)

    # owner with the signed URL → allowed
    key = up["storage_key"]
    uid = user_tokens["access_token"] and client.get("/auth/me", headers=h1).json()["id"]
    r = client.get(up["image_url"])
    assert r.status_code == 200

    # the SAME signature for a different user → rejected
    from urllib.parse import urlparse, parse_qs
    parsed = parse_qs(urlparse(up["image_url"]).query)
    forged = f"/images/{key}?uid=attacker&ttl={parsed['ttl'][0]}&sig={parsed['sig'][0]}"
    assert client.get(forged).status_code == 403

    # no signature at all → rejected
    assert client.get(f"/images/{key}?uid={uid}&ttl=900&sig=deadbeef").status_code == 403
    assert client.get(f"/images/{key}").status_code == 422


def _auth_header(tokens):
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def auth_header(tokens):
    return _auth_header(tokens)
