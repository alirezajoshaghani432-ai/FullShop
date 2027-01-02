"""Generation pipeline: create, duplicate protection, provider failure → refund +
dead-letter, leave-and-return polling, cancellation (SCENARIOS 3-6, 9)."""
import uuid

from app.worker import run_generation
from tests.conftest import auth_header, create_job, upload_photo


def _setup(client, user_tokens):
    h = auth_header(user_tokens)
    upload_photo(client, h)
    style_id = client.get("/hairstyles").json()["items"][0]["id"]
    return h, style_id


def test_consent_required(client, user_tokens):
    h, style_id = _setup(client, user_tokens)
    r = client.post("/generations", json={"hairstyle_id": style_id, "consent_granted": False}, headers=h)
    assert r.status_code == 403


def test_job_created_queued_and_charged(client, user_tokens):
    h, style_id = _setup(client, user_tokens)
    r = create_job(client, h, style_id, idem=uuid.uuid4().hex)
    assert r.status_code == 200, r.text
    job = r.json()
    assert job["status"] == "queued"
    assert job["credits_spent"] == 1
    balance = client.get("/billing/credits", headers=h).json()
    assert balance["plan_credits_left"] == 2  # 3 bonus - 1 charge


def test_duplicate_request_returns_same_job_no_double_charge(client, user_tokens):
    h, style_id = _setup(client, user_tokens)
    key = uuid.uuid4().hex
    r1 = create_job(client, h, style_id, idem=key)
    r2 = create_job(client, h, style_id, idem=key)
    assert r1.json()["id"] == r2.json()["id"]
    balance = client.get("/billing/credits", headers=h).json()
    assert balance["plan_credits_left"] == 2  # charged once only


def test_insufficient_credits_402(client, user_tokens):
    h, style_id = _setup(client, user_tokens)
    for _ in range(3):
        assert create_job(client, h, style_id, idem=uuid.uuid4().hex).status_code == 200
    r = create_job(client, h, style_id, idem=uuid.uuid4().hex)
    assert r.status_code == 402  # 3 bonus credits exhausted


def test_provider_not_configured_fails_honestly_refunds_and_dead_letters(client, user_tokens):
    """SCENARIO 9 — provider outage: job fails honestly, credits refunded, nothing lost."""
    h, style_id = _setup(client, user_tokens)
    job = create_job(client, h, style_id, idem=uuid.uuid4().hex).json()
    result = run_generation(job["id"])          # provider = none → NotConfiguredProvider
    assert result["status"] == "failed"
    r = client.get(f"/generations/{job['id']}", headers=h)
    assert r.json()["status"] == "failed"
    assert "not configured" in r.json()["error"].lower()
    balance = client.get("/billing/credits", headers=h).json()
    assert balance["plan_credits_left"] == 3    # refunded exactly
    ledger = client.get("/billing/credits/ledger", headers=h).json()
    assert any(e["entry_type"] == "generation_refund" for e in ledger)
    admin = {"Authorization": _admin_token(client)}
    assert len(client.get("/admin/failed-jobs", headers=admin).json()) >= 1


def _admin_token(client) -> str:
    from tests.conftest import _admin_headers
    return _admin_headers(client)["Authorization"].split(" ", 1)[1]


def test_provider_success_path(client, user_tokens, monkeypatch):
    """Configured provider: submit → poll succeeded → completed + signed result URL."""
    h, style_id = _setup(client, user_tokens)

    class StubProvider:
        name = "stub"

        def submit(self, job, image_bytes, mime):
            return "task_123"

        def poll(self, ref):
            return ("succeeded", f"results/{ref}.jpg")

    from app.services import generation_service as gs
    monkeypatch.setattr(gs, "get_provider", lambda: StubProvider())
    job = create_job(client, h, style_id, idem=uuid.uuid4().hex).json()
    result = run_generation(job["id"])
    assert result["status"] == "completed"
    out = client.get(f"/generations/{job['id']}", headers=h).json()
    assert out["status"] == "completed" and out["result_image_url"]


def test_leave_and_return_polling(client, user_tokens):
    """SCENARIO 5 — the client can leave and come back: state lives on the backend."""
    h, style_id = _setup(client, user_tokens)
    job = create_job(client, h, style_id, idem=uuid.uuid4().hex).json()
    # "leave" the screen — status survives; history endpoint shows it
    r = client.get("/generations", headers=h)
    assert any(j["id"] == job["id"] for j in r.json())
    # run once without provider → stays honest
    run_generation(job["id"])
    r = client.get(f"/generations/{job['id']}", headers=h)
    assert r.json()["status"] in ("failed",)


def test_cancel_refunds(client, user_tokens):
    h, style_id = _setup(client, user_tokens)
    job = create_job(client, h, style_id, idem=uuid.uuid4().hex).json()
    r = client.post(f"/generations/{job['id']}/cancel", headers=h)
    assert r.status_code == 200
    assert client.get("/billing/credits", headers=h).json()["plan_credits_left"] == 3
    # completed/failed jobs can't be cancelled
    assert client.post(f"/generations/{job['id']}/cancel", headers=h).status_code == 409
