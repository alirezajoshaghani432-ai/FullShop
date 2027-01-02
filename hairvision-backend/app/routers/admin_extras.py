"""Admin extras with GRANULAR role enforcement (Master Prompt §10):
content manager, support agent, finance manager, analyst, admin, super."""
import os
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func as sa_func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import require_any, require_staff  # noqa: F401
from ..models import (AIProvider, AuditLog, Collection, Coupon, CouponRedemption,
                      SupportTicket, Translation, User, utcnow)

router = APIRouter(prefix="/admin", tags=["admin-extras"])


def audit(db: Session, actor_id: str | None, action: str, target: str | None = None, meta: dict | None = None):
    db.add(AuditLog(actor_id=actor_id, action=action, target=target, meta=meta or {}))


# ─────────────── collections (content manager) ───────────────
@router.get("/collections")
def list_collections(user: User = Depends(require_any("content", "support", "admin", "super")),
                     db: Session = Depends(get_db)):
    rows = db.execute(select(Collection).order_by(Collection.sort)).scalars().all()
    return [{"id": c.id, "title": c.title, "subtitle": c.subtitle, "cover_url": c.cover_url,
             "tag": c.tag, "sort": c.sort, "enabled": c.enabled,
             "style_ids": c.style_ids or []} for c in rows]


@router.post("/collections", status_code=201)
def create_collection(body: dict, user: User = Depends(require_any("content", "admin", "super")),
                      db: Session = Depends(get_db)):
    if not (body.get("title") or {}).get("en"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "title.en required")
    c = Collection(title=body.get("title"), subtitle=body.get("subtitle"),
                   cover_url=body.get("cover_url"), style_ids=body.get("style_ids") or [],
                   tag=body.get("tag"), sort=int(body.get("sort") or 0),
                   enabled=bool(body.get("enabled", True)))
    db.add(c)
    audit(db, user.id, "create_collection", c.id)
    db.commit()
    return {"id": c.id}


@router.put("/collections/{collection_id}")
def update_collection(collection_id: str, body: dict,
                      user: User = Depends(require_any("content", "admin", "super")),
                      db: Session = Depends(get_db)):
    c = db.get(Collection, collection_id)
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "collection not found")
    for field in ("title", "subtitle", "cover_url", "style_ids", "tag", "sort", "enabled"):
        if field in body:
            setattr(c, field, body[field])
    audit(db, user.id, "update_collection", collection_id)
    db.commit()
    return {"id": c.id}


@router.delete("/collections/{collection_id}", status_code=204)
def delete_collection(collection_id: str,
                      user: User = Depends(require_any("content", "admin", "super")),
                      db: Session = Depends(get_db)):
    c = db.get(Collection, collection_id)
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "collection not found")
    db.delete(c)
    audit(db, user.id, "delete_collection", collection_id)
    db.commit()
    return None


# ─────────────── AI provider registry (admin) ───────────────
@router.get("/ai-providers")
def list_providers(user: User = Depends(require_any("admin", "super")), db: Session = Depends(get_db)):
    rows = db.execute(select(AIProvider).order_by(AIProvider.priority)).scalars().all()
    return [{"id": p.id, "name": p.name, "kind": p.kind, "base_url": p.base_url,
             "api_key_env": p.api_key_env, "model": p.model, "priority": p.priority,
             "enabled": p.enabled, "timeout_s": p.timeout_s,
             "key_present": bool(os.getenv(p.api_key_env, "")) if p.api_key_env else False}
            for p in rows]


@router.post("/ai-providers", status_code=201)
def create_provider(body: dict, user: User = Depends(require_any("admin", "super")),
                    db: Session = Depends(get_db)):
    name = (body.get("name") or "").strip()
    if not name or not (body.get("base_url") or "").startswith("http"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "name and http base_url required")
    p = AIProvider(name=name, kind=body.get("kind", "http"), base_url=body["base_url"],
                   api_key_env=body.get("api_key_env", ""), model=body.get("model", ""),
                   priority=int(body.get("priority", 100)), enabled=bool(body.get("enabled", True)),
                   timeout_s=int(body.get("timeout_s", 60)))
    db.add(p)
    audit(db, user.id, "create_ai_provider", name)
    db.commit()
    return {"id": p.id}


@router.put("/ai-providers/{provider_id}")
def update_provider(provider_id: str, body: dict,
                    user: User = Depends(require_any("admin", "super")),
                    db: Session = Depends(get_db)):
    p = db.get(AIProvider, provider_id)
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "provider not found")
    for field in ("base_url", "api_key_env", "model", "priority", "enabled", "timeout_s", "kind"):
        if field in body:
            setattr(p, field, body[field])
    audit(db, user.id, "update_ai_provider", p.name)
    db.commit()
    return {"id": p.id, "name": p.name, "base_url": p.base_url, "model": p.model,
            "priority": p.priority, "enabled": p.enabled, "timeout_s": p.timeout_s}


@router.post("/ai-providers/{provider_id}/test")
def test_provider(provider_id: str, user: User = Depends(require_any("admin", "super")),
                  db: Session = Depends(get_db)):
    """Honest health probe of the provider contract endpoint — reports real reachability."""
    p = db.get(AIProvider, provider_id)
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "provider not found")
    key = os.getenv(p.api_key_env, "") if p.api_key_env else ""
    try:
        r = httpx.get(f"{p.base_url.rstrip('/')}/health", timeout=min(10, p.timeout_s or 10),
                      headers={"Authorization": f"Bearer {key}"} if key else {})
        ok = r.status_code == 200
        return {"ok": ok, "http_status": r.status_code,
                "detail": "provider reachable" if ok else f"unexpected status {r.status_code}"}
    except httpx.HTTPError as e:
        return {"ok": False, "http_status": None, "detail": f"unreachable: {type(e).__name__}"}


# ─────────────── coupons (finance manager) ───────────────
@router.get("/coupons")
def list_coupons(user: User = Depends(require_any("finance", "admin", "super")),
                 db: Session = Depends(get_db)):
    rows = db.execute(select(Coupon).order_by(Coupon.created_at.desc())).scalars().all()
    used = dict(db.execute(select(CouponRedemption.coupon_id, sa_func.count())
                           .group_by(CouponRedemption.coupon_id)).all())
    return [{"id": c.id, "code": c.code, "credits": c.credits,
             "max_redemptions": c.max_redemptions, "used": used.get(c.id, 0),
             "enabled": c.enabled, "expires_at": c.expires_at.isoformat() if c.expires_at else None}
            for c in rows]


@router.post("/coupons", status_code=201)
def create_coupon(body: dict, user: User = Depends(require_any("finance", "admin", "super")),
                  db: Session = Depends(get_db)):
    code = (body.get("code") or "").strip().upper()
    credits = int(body.get("credits") or 0)
    if not code or credits <= 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "code and positive credits required")
    if db.execute(select(Coupon).where(Coupon.code == code)).scalar_one_or_none():
        raise HTTPException(status.HTTP_409_CONFLICT, "coupon code already exists")
    expires = body.get("expires_at")
    if isinstance(expires, str) and expires:
        expires = datetime.fromisoformat(expires.replace("Z", "+00:00"))
    c = Coupon(code=code, credits=credits,
               max_redemptions=int(body.get("max_redemptions", 1000)),
               per_user_limit=int(body.get("per_user_limit", 1)),
               expires_at=expires, enabled=bool(body.get("enabled", True)))
    db.add(c)
    audit(db, user.id, "create_coupon", code, {"credits": credits})
    db.commit()
    return {"id": c.id, "code": c.code}


@router.put("/coupons/{coupon_id}")
def update_coupon(coupon_id: str, body: dict,
                  user: User = Depends(require_any("finance", "admin", "super")),
                  db: Session = Depends(get_db)):
    c = db.get(Coupon, coupon_id)
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "coupon not found")
    if "enabled" in body:
        c.enabled = bool(body["enabled"])
    if "credits" in body:
        c.credits = max(1, int(body["credits"]))
    if "expires_at" in body:
        c.expires_at = body["expires_at"]
    audit(db, user.id, "update_coupon", c.code)
    db.commit()
    return {"id": c.id, "enabled": c.enabled}


# ─────────────── translations (content manager) ───────────────
@router.get("/translations")
def list_translations(lang: str | None = None,
                      user: User = Depends(require_any("content", "admin", "super")),
                      db: Session = Depends(get_db)):
    stmt = select(Translation)
    if lang:
        stmt = stmt.where(Translation.lang == lang)
    rows = db.execute(stmt).scalars().all()
    return [{"id": t.id, "lang": t.lang, "key": t.key, "value": t.value} for t in rows]


@router.put("/translations")
def upsert_translation(body: dict, user: User = Depends(require_any("content", "admin", "super")),
                       db: Session = Depends(get_db)):
    lang = (body.get("lang") or "").strip()
    key = (body.get("key") or "").strip()
    value = body.get("value")
    if not lang or not key or value is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "lang, key, value required")
    t = db.execute(select(Translation).where(Translation.lang == lang, Translation.key == key)
                   ).scalar_one_or_none()
    if t is None:
        t = Translation(lang=lang, key=key, value=str(value))
        db.add(t)
    else:
        t.value = str(value)
    audit(db, user.id, "upsert_translation", f"{lang}:{key}")
    db.commit()
    return {"lang": lang, "key": key, "value": t.value}


# ─────────────── support tickets (support agent) ───────────────
@router.get("/tickets")
def list_tickets(status_filter: str | None = None,
                 user: User = Depends(require_any("support", "admin", "super")),
                 db: Session = Depends(get_db)):
    stmt = select(SupportTicket).order_by(SupportTicket.created_at.desc())
    if status_filter:
        stmt = stmt.where(SupportTicket.status == status_filter)
    rows = db.execute(stmt.limit(100)).scalars().all()
    return [{"id": t.id, "user_id": t.user_id, "email": t.email, "subject": t.subject,
             "body": t.body, "status": t.status, "priority": t.priority,
             "replies": t.replies or [], "created_at": t.created_at.isoformat()} for t in rows]


@router.post("/tickets/{ticket_id}/reply")
def reply_ticket(ticket_id: str, body: dict,
                 user: User = Depends(require_any("support", "admin", "super")),
                 db: Session = Depends(get_db)):
    t = db.get(SupportTicket, ticket_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ticket not found")
    text = (body.get("reply") or "").strip()
    if not text:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "reply text required")
    t.replies = list(t.replies or []) + [{"by": user.display_name, "reply": text,
                                          "at": utcnow().isoformat()}]
    t.status = body.get("status", "answered")
    audit(db, user.id, "reply_ticket", ticket_id)
    db.commit()
    return {"id": t.id, "status": t.status, "replies": t.replies}


# ─────────────── analyst-grade stats (role demo + real data) ───────────────
@router.get("/usage-stats")
def usage_stats(user: User = Depends(require_any("analyst", "admin", "super")),
                db: Session = Depends(get_db)):
    from ..models import CreditLedger, GenerationJob
    total_jobs = db.execute(select(sa_func.count()).select_from(GenerationJob)).scalar()
    by_status = dict(db.execute(select(GenerationJob.status, sa_func.count())
                                .group_by(GenerationJob.status)).all())
    ledger_by_type = dict(db.execute(select(CreditLedger.entry_type, sa_func.count())
                                     .group_by(CreditLedger.entry_type)).all())
    credits_granted = db.execute(select(sa_func.coalesce(sa_func.sum(CreditLedger.purchased_delta), 0))
                                 .where(CreditLedger.purchased_delta > 0)).scalar()
    return {"jobs_total": total_jobs, "jobs_by_status": by_status,
            "ledger_by_type": ledger_by_type, "purchased_credits_granted": int(credits_granted)}
