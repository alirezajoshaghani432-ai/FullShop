"""Credit integrity (SCENARIO 10): atomic charges, no double-spend, refunds once,
negative balances impossible, admin-adjust always ledgered."""
import threading
import uuid

from tests.conftest import auth_header, create_job, upload_photo


def test_ledger_records_after_balances(client, user_tokens):
    h = auth_header(user_tokens)
    ledger = client.get("/billing/credits/ledger", headers=h).json()
    assert ledger[0]["entry_type"] == "registration_bonus"
    assert ledger[0]["balance_plan_after"] == 3


def test_concurrent_generation_cannot_double_spend(client, user_tokens):
    """Two parallel requests race for the last credit — exactly ONE must win,
    and the final balance must be zero (never negative, never double-charged)."""
    h = auth_header(user_tokens)
    upload_photo(client, h)
    style_id = client.get("/hairstyles").json()["items"][0]["id"]
    # consume two of the three bonus credits
    assert create_job(client, h, style_id, idem=uuid.uuid4().hex).status_code == 200
    assert create_job(client, h, style_id, idem=uuid.uuid4().hex).status_code == 200

    results: list[int] = []
    lock = threading.Lock()

    def fire():
        r = create_job(client, h, style_id, idem=uuid.uuid4().hex)
        with lock:
            results.append(r.status_code)

    threads = [threading.Thread(target=fire) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    winners = [c for c in results if c == 200]
    losers = [c for c in results if c == 402]
    assert len(winners) + len(losers) == 2
    assert len(winners) <= 1            # at most one job could be paid for
    balance = client.get("/billing/credits", headers=h).json()
    assert balance["plan_credits_left"] + balance["purchased_credits"] == 0
    assert balance["plan_credits_left"] >= 0 and balance["purchased_credits"] >= 0


def test_admin_adjust_is_ledgered(client, admin_headers, user_tokens):
    from app.db import SessionLocal
    from app.models import CreditLedger, User
    h = auth_header(user_tokens)
    uid = client.get("/auth/me", headers=h).json()["id"]
    db = SessionLocal()
    try:
        user = db.get(User, uid)
        from app.services.credit_service import CreditService
        svc = CreditService(db)
        svc.grant(user, entry_type="admin_adjust", plan_delta=10, reason="support compensation",
                  idempotency_key=f"adj:{uuid.uuid4().hex}", actor_id="admin")
        db.commit()
        # replaying the same idempotency key must NOT grant twice
        r1 = svc.grant(user, entry_type="admin_adjust", plan_delta=10, reason="dup",
                       idempotency_key="adj:fixed-key", actor_id="admin")
        db.commit()
        r2 = svc.grant(user, entry_type="admin_adjust", plan_delta=10, reason="dup",
                       idempotency_key="adj:fixed-key", actor_id="admin")
        db.commit()
        assert r1 is not None and r2 is None
        entries = [e for e in db.query(CreditLedger).filter(CreditLedger.user_id == uid).all()]
        assert len([e for e in entries if e.idempotency_key == "adj:fixed-key"]) == 1
    finally:
        db.close()
    balance = client.get("/billing/credits", headers=h).json()
    assert balance["plan_credits_left"] == 23  # 3 bonus + 10 admin + 10 (dup key ignored)
