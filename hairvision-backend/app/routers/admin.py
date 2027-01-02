"""CMS + admin: hairstyle CRUD, banners, config publish/rollback, users, tickets, audit.
All staff-only. Sensitive actions land in the audit log."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import desc, func, or_
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_current_user, require_staff
from ..models import (AppConfig, AuditLog, Banner, FailedJob, GenerationJob, Hairstyle,
                      User, UserActivity, utcnow)
from ..schemas import BannerIn, HairstyleIn
from ..services import recommend_service
from ..services.cms_service import current_published, publish, rollback_to

router = APIRouter(prefix="/admin", tags=["admin"])


def audit(db: Session, actor_id: str | None, action: str, target: str | None = None, meta: dict | None = None):
    db.add(AuditLog(actor_id=actor_id, action=action, target=target, meta=meta or {}))


# ── analytics ──
@router.get("/stats")
def platform_stats(user: User = Depends(require_staff), db: Session = Depends(get_db)):
    day_ago = utcnow() - timedelta(days=1)
    return {
        "users_total": db.query(func.count(User.id)).scalar(),
        "users_active": db.query(func.count(User.id)).filter(User.status == "active").scalar(),
        "new_today": db.query(func.count(User.id)).filter(User.created_at >= day_ago).scalar(),
        "generations_total": db.query(func.count(GenerationJob.id)).scalar(),
        "generations_completed": db.query(func.count(GenerationJob.id)).filter(GenerationJob.status == "completed").scalar(),
        "generations_failed": db.query(func.count(GenerationJob.id)).filter(GenerationJob.status == "failed").scalar(),
        "dead_letters": db.query(func.count(FailedJob.id)).scalar(),
        "hairstyles": db.query(func.count(Hairstyle.id)).filter(Hairstyle.enabled.is_(True)).scalar(),
        "config_version": current_published(db).version if current_published(db) else 0,
    }


@router.get("/activity")
def recent_activity(limit: int = 20, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    rows = db.query(UserActivity).order_by(desc(UserActivity.created_at)).limit(limit).all()
    return [{"id": r.id, "user_id": r.user_id, "event": r.event, "meta": r.meta,
             "created_at": r.created_at.isoformat()} for r in rows]


@router.get("/audit")
def audit_logs(limit: int = 100, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    rows = db.query(AuditLog).order_by(desc(AuditLog.created_at)).limit(limit).all()
    return [{"id": r.id, "actor_id": r.actor_id, "action": r.action, "target": r.target,
             "meta": r.meta, "created_at": r.created_at.isoformat()} for r in rows]


# ── hairstyle catalog CRUD ──
@router.post("/hairstyles", status_code=status.HTTP_201_CREATED)
def create_hairstyle(body: HairstyleIn, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    style = Hairstyle(**body.model_dump())
    db.add(style)
    audit(db, user.id, "create_hairstyle", style.id, {"name": body.name.get("en")})
    db.commit()
    return {"id": style.id}


@router.put("/hairstyles/{style_id}")
def update_hairstyle(style_id: str, body: HairstyleIn, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    style = db.get(Hairstyle, style_id)
    if style is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "hairstyle not found")
    for k, v in body.model_dump().items():
        setattr(style, k, v)
    audit(db, user.id, "update_hairstyle", style_id)
    db.commit()
    return {"ok": True}


@router.delete("/hairstyles/{style_id}")
def delete_hairstyle(style_id: str, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    style = db.get(Hairstyle, style_id)
    if style is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "hairstyle not found")
    style.deleted_at = utcnow()   # soft delete
    audit(db, user.id, "delete_hairstyle", style_id)
    db.commit()
    return {"ok": True}


# ── banners ──
@router.get("/banners")
def list_banners(user: User = Depends(require_staff), db: Session = Depends(get_db)):
    rows = db.query(Banner).order_by(Banner.sort).all()
    return [{"id": b.id, "title": b.title, "subtitle": b.subtitle, "cta_label": b.cta_label,
             "target_route": b.target_route, "image_url": b.image_url, "gradient": b.gradient,
             "enabled": b.enabled, "sort": b.sort} for b in rows]


@router.post("/banners", status_code=status.HTTP_201_CREATED)
def create_banner(body: BannerIn, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    data = body.model_dump()
    from datetime import datetime as dt

    def _parse_iso(v: str | None):
        if not v:
            return None
        return dt.fromisoformat(v.replace("Z", "+00:00"))

    data["start_at"] = _parse_iso(data.get("start_at"))
    data["end_at"] = _parse_iso(data.get("end_at"))
    b = Banner(**data)
    db.add(b)
    audit(db, user.id, "create_banner", b.id)
    db.commit()
    return {"id": b.id}


@router.delete("/banners/{banner_id}")
def delete_banner(banner_id: str, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    b = db.get(Banner, banner_id)
    if b is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "banner not found")
    b.enabled = False   # soft disable
    audit(db, user.id, "disable_banner", banner_id)
    db.commit()
    return {"ok": True}


# ── remote config: versioned publish + rollback ──
@router.get("/config/versions")
def config_versions(user: User = Depends(require_staff), db: Session = Depends(get_db)):
    rows = db.query(AppConfig).order_by(desc(AppConfig.version)).limit(20).all()
    return [{"version": r.version, "status": r.status, "published_at": r.published_at.isoformat() if r.published_at else None,
             "created_by": r.created_by} for r in rows]


@router.post("/config/publish")
def publish_config(body: dict, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    payload = (body or {}).get("payload")
    if not isinstance(payload, dict):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "payload object required")
    cfg = publish(db, payload, user.id)
    audit(db, user.id, "publish_config", f"v{cfg.version}")
    db.commit()
    return {"version": cfg.version}


@router.post("/config/rollback")
def rollback_config(body: dict, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    version = (body or {}).get("version")
    try:
        cfg = rollback_to(db, int(version), user.id)
    except (ValueError, TypeError):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "version not found")
    audit(db, user.id, "rollback_config", f"v{cfg.version}")
    db.commit()
    return {"version": cfg.version}


# ── users ──
@router.get("/users")
def list_users(q: str | None = None, page: int = 1, limit: int = 20,
               user: User = Depends(require_staff), db: Session = Depends(get_db)):
    query = db.query(User).filter(User.deleted_at.is_(None))
    if q:
        query = query.filter(or_(User.email.ilike(f"%{q}%"), User.display_name.ilike(f"%{q}%")))
    total = query.count()
    rows = query.order_by(User.created_at.desc()).offset((page - 1) * limit).limit(limit).all()
    return {"items": [{"id": u.id, "email": u.email, "display_name": u.display_name, "plan": u.plan,
                       "status": u.status, "roles": u.roles or [], "created_at": u.created_at.isoformat()}
                      for u in rows], "page": page, "total": total}


@router.put("/users/{user_id}/status")
def set_user_status(user_id: str, body: dict, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "user not found")
    new_status = (body or {}).get("status")
    if new_status not in ("active", "suspended"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "status must be active|suspended")
    target.status = new_status
    audit(db, user.id, f"user_{new_status}", target.email)
    db.commit()
    return {"ok": True}


# ── dead letters (job recovery queue) ──
@router.get("/failed-jobs")
def failed_jobs(user: User = Depends(require_staff), db: Session = Depends(get_db)):
    rows = db.query(FailedJob).order_by(desc(FailedJob.created_at)).limit(50).all()
    return [{"id": r.id, "job_id": r.job_id, "error": r.error, "attempts": r.attempts,
             "created_at": r.created_at.isoformat()} for r in rows]


# ── admin MFA status (honest pending marker) ──
@router.get("/mfa-status")
def mfa_status(user: User = Depends(require_staff)):
    return {"mfa": "pending_configuration",
            "note": "TOTP enrollment ships with Phase 5; admin accounts must enable it before production."}
