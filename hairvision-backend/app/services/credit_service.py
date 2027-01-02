"""Financial-grade credit operations.

Invariants (Master Prompt 04 §13 / SCENARIO 10):
- Balances change ONLY inside transactions, guarded by row locks
  (SELECT ... FOR UPDATE on PostgreSQL; BEGIN IMMEDIATE serialization on SQLite dev).
- Every delta writes an immutable ledger row with after-balances.
- Idempotency keys make charge/refund safe to retry — no double charge, ever.
- Negative balances are structurally impossible.
"""
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import CreditAccount, CreditLedger, GenerationJob, Notification, User


class InsufficientCredits(Exception):
    pass


class CreditService:
    def __init__(self, db: Session):
        self.db = db

    def ensure_account(self, user: User) -> CreditAccount:
        acct = self.db.get(CreditAccount, user.id)
        if acct is None:
            acct = CreditAccount(user_id=user.id, plan_credits=0, purchased_credits=0,
                                 monthly_quota=settings.free_monthly_credits)
            self.db.add(acct)
            self.db.flush()
        return acct

    def _locked_account(self, user: User) -> CreditAccount:
        """Row-locked read. with_for_update() is a row lock on PostgreSQL and is
        safely ignored by the SQLite dialect (dev/tests rely on BEGIN IMMEDIATE)."""
        return self.db.execute(
            select(CreditAccount).where(CreditAccount.user_id == user.id).with_for_update()
        ).scalar_one()

    def grant(self, user: User, entry_type: str, plan_delta: int = 0, purchased_delta: int = 0,
              reason: str = "", idempotency_key: str | None = None,
              actor_id: str | None = None, job_id: str | None = None) -> CreditLedger | None:
        """Positive grant (bonus / purchase / refund / promo / admin adjust). Idempotent by key."""
        if idempotency_key:
            existing = self.db.execute(
                select(CreditLedger).where(CreditLedger.idempotency_key == idempotency_key)
            ).scalar_one_or_none()
            if existing is not None:
                return None  # duplicate request — already applied
        self.ensure_account(user)          # create if missing
        acct = self._locked_account(user)  # locked re-read
        acct.plan_credits += plan_delta
        acct.purchased_credits += purchased_delta
        assert acct.plan_credits >= 0 and acct.purchased_credits >= 0
        row = CreditLedger(
            user_id=user.id, job_id=job_id, entry_type=entry_type,
            plan_delta=plan_delta, purchased_delta=purchased_delta,
            balance_plan_after=acct.plan_credits, balance_purchased_after=acct.purchased_credits,
            reason=reason, idempotency_key=idempotency_key, actor_id=actor_id,
        )
        self.db.add(row)
        self.db.flush()
        return row

    def charge_for_job(self, user: User, job: GenerationJob, cost: int | None = None,
                       idempotency_key: str | None = None) -> CreditLedger:
        """Atomic deduction for a generation job.
        Plan credits are consumed first, then purchased credits."""
        cost = settings.generation_cost_credits if cost is None else cost
        if idempotency_key:
            existing = self.db.execute(
                select(CreditLedger).where(
                    CreditLedger.entry_type == "generation_charge",
                    CreditLedger.user_id == user.id,
                    CreditLedger.idempotency_key == idempotency_key,
                )
            ).scalar_one_or_none()
            if existing is not None:
                job.credits_spent = cost
                return existing  # retry of the same logical request — no second charge

        acct = self._locked_account(user)
        if acct.plan_credits + acct.purchased_credits < cost:
            raise InsufficientCredits()

        used_plan = min(acct.plan_credits, cost)
        acct.plan_credits -= used_plan
        acct.purchased_credits -= cost - used_plan
        assert acct.plan_credits >= 0 and acct.purchased_credits >= 0

        entry = CreditLedger(
            user_id=user.id, job_id=job.id, entry_type="generation_charge",
            plan_delta=-used_plan, purchased_delta=-(cost - used_plan),
            balance_plan_after=acct.plan_credits, balance_purchased_after=acct.purchased_credits,
            reason=idempotency_key or job.id, idempotency_key=idempotency_key,
        )
        self.db.add(entry)
        self.db.flush()
        job.credits_spent = cost
        return entry

    def refund_job(self, user: User, job: GenerationJob, reason: str = "generation failed") -> CreditLedger | None:
        """Refund exactly what a failed job charged — idempotent (once per job)."""
        key = f"refund:{job.id}"
        existing = self.db.execute(
            select(CreditLedger).where(
                CreditLedger.entry_type == "generation_refund", CreditLedger.reason == key
            )
        ).scalar_one_or_none()
        if existing is not None:
            return None
        amount = job.credits_spent or job.credits_reserved
        if amount <= 0:
            return None
        ledger = self.grant(
            user, entry_type="generation_refund", plan_delta=amount,
            reason=key, idempotency_key=key, job_id=job.id,
        )
        job.credits_spent = 0
        self.db.add(Notification(
            user_id=user.id, kind="billing",
            title={"en": "Credits refunded", "fa": "اعتبار بازگشت داده شد"},
            body={"en": f"{amount} credit(s) refunded after a failed generation.",
                  "fa": f"{amount} اعتبار پس از پردازش ناموفق بازگشت داده شد."},
        ))
        return ledger

    def balance(self, user: User) -> dict:
        acct = self.ensure_account(user)
        return {
            "plan_credits_left": acct.plan_credits,
            "purchased_credits": acct.purchased_credits,
            "monthly_quota": acct.monthly_quota,
        }
