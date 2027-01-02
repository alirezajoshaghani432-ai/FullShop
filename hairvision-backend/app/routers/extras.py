"""User-facing extras: curated collections, translations, support tickets, coupon redemption."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func as sa_func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_current_user
from ..models import (Collection, Coupon, CouponRedemption, Hairstyle,
                      SupportTicket, Translation, User, utcnow)
from ..services.credit_service import CreditService

router = APIRouter(tags=["extras"])


@router.get("/collections")
def public_collections(tag: str | None = None, lang: str = "en",
                       db: Session = Depends(get_db)):
    """Curated inspiration boards with a style preview slice (Master Prompt §6)."""
    stmt = select(Collection).where(Collection.enabled.is_(True)).order_by(Collection.sort)
    if tag:
        stmt = stmt.where(Collection.tag == tag)
    rows = db.execute(stmt).scalars().all()
    out = []
    for c in rows:
        ids = (c.style_ids or [])[:6]
        styles = []
        if ids:
            for s in db.execute(select(Hairstyle).where(Hairstyle.id.in_(ids),
                                                        Hairstyle.enabled.is_(True))).scalars():
                styles.append({"id": s.id, "name": (s.name or {}).get(lang) or (s.name or {}).get("en"),
                               "image_url": s.image_key, "popularity": s.popularity})
        out.append({"id": c.id,
                    "title": (c.title or {}).get(lang) or (c.title or {}).get("en"),
                    "subtitle": ((c.subtitle or {}).get(lang) or (c.subtitle or {}).get("en")) if c.subtitle else None,
                    "cover_url": c.cover_url, "tag": c.tag, "style_count": len(c.style_ids or []),
                    "styles": styles})
    return out


@router.get("/collections/{collection_id}")
def public_collection(collection_id: str, lang: str = "en", db: Session = Depends(get_db)):
    c = db.get(Collection, collection_id)
    if c is None or not c.enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "collection not found")
    styles = []
    for s in db.execute(select(Hairstyle).where(Hairstyle.id.in_(c.style_ids or []),
                                                Hairstyle.enabled.is_(True))
                        .order_by(Hairstyle.popularity.desc())).scalars():
        styles.append({"id": s.id, "name": (s.name or {}).get(lang) or (s.name or {}).get("en"),
                       "image_url": s.image_key, "popularity": s.popularity,
                       "length": s.length, "tags": s.tags or []})
    return {"id": c.id, "title": (c.title or {}).get(lang) or (c.title or {}).get("en"),
            "subtitle": (c.subtitle or {}).get(lang) if c.subtitle else None,
            "cover_url": c.cover_url, "tag": c.tag, "styles": styles}


@router.get("/translations/{lang}")
def translations(lang: str, db: Session = Depends(get_db)):
    if len(lang) > 8:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "invalid lang")
    rows = db.execute(select(Translation).where(Translation.lang == lang)).scalars().all()
    return {"lang": lang, "count": len(rows), "strings": {r.key: r.value for r in rows}}


@router.post("/support/tickets", status_code=201)
def create_ticket(body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    subject = (body.get("subject") or "").strip()
    text = (body.get("body") or "").strip()
    if not subject or not text:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "subject and body required")
    t = SupportTicket(user_id=user.id, email=user.email, subject=subject[:200], body=text)
    db.add(t)
    db.commit()
    return {"id": t.id, "status": t.status, "created_at": t.created_at.isoformat()}


@router.get("/support/tickets")
def my_tickets(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(SupportTicket).where(SupportTicket.user_id == user.id)
                      .order_by(SupportTicket.created_at.desc())).scalars().all()
    return [{"id": t.id, "subject": t.subject, "status": t.status,
             "replies": t.replies or [], "created_at": t.created_at.isoformat()} for t in rows]


@router.post("/billing/coupons/redeem")
def redeem_coupon(body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Coupon → purchased credits. Idempotent per user, per-user + global limits, honest failures."""
    code = (body.get("code") or "").strip().upper()
    if not code:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "code required")
    c = db.execute(select(Coupon).where(Coupon.code == code)).scalar_one_or_none()
    if c is None or not c.enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "coupon not found")
    now = utcnow()
    if c.expires_at is not None:
        exp = c.expires_at
        if isinstance(exp, str):
            exp = datetime.fromisoformat(exp.replace("Z", "+00:00"))
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < now:
            raise HTTPException(status.HTTP_409_CONFLICT, "coupon expired")
    used_total = db.execute(select(sa_func.count()).select_from(CouponRedemption)
                            .where(CouponRedemption.coupon_id == c.id)).scalar()
    if used_total >= c.max_redemptions:
        raise HTTPException(status.HTTP_409_CONFLICT, "coupon fully redeemed")
    used_by_user = db.execute(select(sa_func.count()).select_from(CouponRedemption)
                              .where(CouponRedemption.coupon_id == c.id,
                                     CouponRedemption.user_id == user.id)).scalar()
    if used_by_user >= max(1, c.per_user_limit):
        raise HTTPException(status.HTTP_409_CONFLICT, "coupon already redeemed by this account")

    entry = CreditService(db).grant(
        user, entry_type="promo", purchased_delta=c.credits,
        reason=f"coupon {c.code}", idempotency_key=f"coupon:{c.id}:{user.id}")
    if entry is not None:
        db.add(CouponRedemption(coupon_id=c.id, user_id=user.id))
        db.commit()
    bal = CreditService(db).balance(user)
    return {"redeemed": True, "credits_added": c.credits, "balance": bal}
