"""Phase 6 — creative workspace: folders, projects, assets, duplicate, soft-delete/restore, IDOR."""
import uuid

from app.worker import run_generation
from tests.conftest import _register, auth_header, create_job, upload_photo


def _mk_project(client, headers, name="My Project", **kw):
    r = client.post("/projects", json={"name": name, **kw}, headers=headers)
    return r


def _stub_provider(monkeypatch):
    class StubProvider:
        name = "stub"
        def submit(self, job, image_bytes, mime):
            return "task_%s" % uuid.uuid4().hex[:8]
        def poll(self, ref):
            return ("succeeded", f"results/{ref}.jpg")
    from app.services import generation_service as gs
    monkeypatch.setattr(gs, "get_provider", lambda: StubProvider())


def _completed_job(client, headers, monkeypatch=None):
    """Full generation through the worker with the test provider stand-in → completed job."""
    if monkeypatch is not None:
        _stub_provider(monkeypatch)
    upload_photo(client, headers)
    style_id = client.get("/hairstyles").json()["items"][0]["id"]
    r = create_job(client, headers, style_id, idem=uuid.uuid4().hex)
    assert r.status_code == 200, r.text
    job = r.json()
    res = run_generation(job["id"])
    assert res["status"] == "completed"
    return client.get(f"/generations/{job['id']}", headers=headers).json()


def test_project_lifecycle(client, user_tokens):
    H = auth_header(user_tokens)

    r = client.post("/folders", json={"name": "Client Work"}, headers=H)
    assert r.status_code == 201, r.text
    folder = r.json()

    r = _mk_project(client, H, "Wedding shoot", folder_id=folder["id"])
    assert r.status_code == 201
    proj = r.json()
    assert proj["folder_id"] == folder["id"]

    r = client.get("/projects", headers=H)
    body = r.json()
    assert body["total"] == 1 and body["items"][0]["asset_count"] == 0
    assert client.get("/projects?folder=root", headers=H).json()["total"] == 0
    assert client.get("/projects?q=wedding", headers=H).json()["total"] == 1

    r = client.patch(f"/projects/{proj['id']}", json={"name": "Wedding v2"}, headers=H)
    assert r.json()["name"] == "Wedding v2"
    r = client.patch(f"/projects/{proj['id']}", json={"folder_id": None}, headers=H)
    assert r.json()["folder_id"] is None

    r = client.post(f"/projects/{proj['id']}/duplicate", headers=H)
    assert r.status_code == 201 and r.json()["name"].endswith("(copy)")

    assert client.delete(f"/projects/{proj['id']}", headers=H).status_code == 204
    assert client.get("/projects", headers=H).json()["total"] == 1
    assert client.get("/projects?include_deleted=true", headers=H).json()["total"] == 2
    r = client.post(f"/projects/{proj['id']}/restore", headers=H)
    assert r.status_code == 200 and r.json()["deleted"] is False


def test_folder_rename_and_delete_moves_projects(client, user_tokens):
    H = auth_header(user_tokens)
    folder = client.post("/folders", json={"name": "Old"}, headers=H).json()
    proj = _mk_project(client, H, folder_id=folder["id"]).json()
    r = client.patch(f"/folders/{folder['id']}", json={"name": "New"}, headers=H)
    assert r.status_code == 200 and r.json()["name"] == "New"
    assert client.delete(f"/folders/{folder['id']}", headers=H).status_code == 204
    assert client.get(f"/projects/{proj['id']}", headers=H).json()["folder_id"] is None


def test_project_idor_blocked(client, user_tokens):
    HA = auth_header(user_tokens)
    other = _register(client, f"other_{uuid.uuid4().hex[:6]}@test.io")
    HB = auth_header(other)
    proj = _mk_project(client, HA).json()
    assert client.get(f"/projects/{proj['id']}", headers=HB).status_code == 403
    assert client.delete(f"/projects/{proj['id']}", headers=HB).status_code == 403
    assert client.patch(f"/projects/{proj['id']}", json={"name": "hijack"}, headers=HB).status_code == 403
    assert client.post(f"/projects/{proj['id']}/duplicate", headers=HB).status_code == 403


def test_asset_from_completed_job_and_idor(client, user_tokens, monkeypatch):
    H = auth_header(user_tokens)
    job = _completed_job(client, H, monkeypatch)
    proj = _mk_project(client, H, "Gen collection").json()

    r = client.post(f"/projects/{proj['id']}/assets",
                    json={"kind": "result", "job_id": job["id"]}, headers=H)
    assert r.status_code == 201, r.text
    asset = r.json()
    assert asset["job_id"] == job["id"]
    assert asset["image_key"]  # resolved server-side from the user's own job

    detail = client.get(f"/projects/{proj['id']}", headers=H).json()
    assert len(detail["assets"]) == 1 and detail["assets"][0]["job_id"] == job["id"]
    assert detail["cover_image_key"] == asset["image_key"]

    # another user cannot attach someone else's job
    other = _register(client, f"eve_{uuid.uuid4().hex[:6]}@test.io")
    HB = auth_header(other)
    proj_b = _mk_project(client, HB).json()
    r = client.post(f"/projects/{proj_b['id']}/assets",
                    json={"kind": "result", "job_id": job["id"]}, headers=HB)
    assert r.status_code == 403

    # arbitrary storage keys are never accepted from the client
    r = client.post(f"/projects/{proj_b['id']}/assets",
                    json={"kind": "evil", "storage_key": "../../etc/passwd"}, headers=HB)
    assert r.status_code == 422


def test_asset_delete_and_project_validation(client, user_tokens, monkeypatch):
    H = auth_header(user_tokens)
    job = _completed_job(client, H, monkeypatch)
    proj = _mk_project(client, H).json()
    asset = client.post(f"/projects/{proj['id']}/assets",
                        json={"kind": "result", "job_id": job["id"]}, headers=H).json()
    assert client.delete(f"/projects/{proj['id']}/assets/{asset['id']}", headers=H).status_code == 204
    assert client.post("/projects", json={"name": ""}, headers=H).status_code == 422
    assert client.post("/projects", json={"name": "x", "folder_id": str(uuid.uuid4())},
                       headers=H).status_code == 404
    assert client.get(f"/projects/{uuid.uuid4()}", headers=H).status_code == 404
    assert client.get("/projects?sort=name", headers=H).status_code == 200
