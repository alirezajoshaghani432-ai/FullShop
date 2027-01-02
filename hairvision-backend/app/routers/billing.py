"""Credits & billing: balance, ledger history, plans, Google Play verification hook."""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_current_user
from ..models import CreditLedger, Payment, Subscription, User
from ..schemas import CreditBalanceOut, LedgerOut, PlanOut
from ..services.credit_service import CreditService

router = APIRouter(prefix="/billing", tags=["billing"])


@router.get("/credits", response_model=CreditBalanceOut)
def credit_balance(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return CreditService(db).balance(user)


@router.get("/credits/ledger", response_model=list[LedgerOut])
def credit_ledger(limit: int = 50, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (db.query(CreditLedger).filter(CreditLedger.user_id == user.id)
            .order_by(CreditLedger.created_at.desc()).limit(limit).all())
    return [LedgerOut(id=r.id, entry_type=r.entry_type, plan_delta=r.plan_delta,
                      purchased_delta=r.purchased_delta,
                      balance_plan_after=r.balance_plan_after,
                      balance_purchased_after=r.balance_purchased_after,
                      reason=r.reason, created_at=r.created_at.isoformat()) for r in rows]


@router.get("/plans", response_model=list[PlanOut])
def plans(db: Session = Depends(get_db)):
    """Server-controlled pricing — never hardcoded in clients."""
    return [
        PlanOut(code="free", name="Free", monthly_price_micros=0, currency="USD",
                monthly_credits=5, features=["5 scans/mo", "Standard queue"], play_product_id=None),
        PlanOut(code="pro_monthly", name="Pro Monthly", monthly_price_micros=6_900_000, currency="USD",
                monthly_credits=60, features=["60 credits/mo", "Priority queue", "All styles"], play_product_id="hv_pro_monthly"),
        PlanOut(code="pro_yearly", name="Pro Yearly", monthly_price_micros=59_900_000, currency="USD",
                monthly_credits=60, features=["60 credits/mo", "Priority queue", "All styles", "2 months free"],
                play_product_id="hv_pro_yearly"),
    ]


@router.post("/google-play/verify")
def verify_google_play(body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Phase 5 integration point (Master Prompt 04 §20):
    1. receive {purchase_token, product_id}
    2. verify against Google Play Developer API (server-side)
    3. activate entitlement + grant subscription credits atomically
    Until the Play project is configured this endpoint MUST NOT fake success."""
    token = (body or {}).get("purchase_token")
    product = (body or {}).get("product_id")
    if not token or not product:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "purchase_token and product_id required")
    raise HTTPException(
        status.HTTP_501_NOT_IMPLEMENTED,
        "Google Play verification pending configuration — entitlement cannot be granted without server-side verification",
    )


@router.get("/payments")
def my_payments(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (db.query(Payment).filter(Payment.user_id == user.id)
            .order_by(Payment.created_at.desc()).limit(50).all())
    return [{"id": p.id, "provider": p.provider, "kind": p.kind, "amount": p.amount,
             "currency": p.currency, "status": p.status, "ref": p.ref,
             "created_at": p.created_at.isoformat()} for p in rows]


@router.get("/subscriptions")
def my_subscriptions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (db.query(Subscription).filter(Subscription.user_id == user.id)
            .order_by(Subscription.created_at.desc()).all())
    return [{"id": s.id, "plan": s.plan, "status": s.status, "provider": s.provider,
             "current_period_end": s.current_period_end.isoformat() if s.current_period_end else None}
            for s in rows]
