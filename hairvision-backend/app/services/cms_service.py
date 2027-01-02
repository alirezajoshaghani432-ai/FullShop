"""CMS service — versioned remote configuration with draft/publish/rollback.
The Android app reads ONLY the latest published payload. Content changes
(banners, hero, section order, limits) never require a client release."""
import json

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from ..models import AppConfig, Banner, utcnow

DEFAULT_CONFIG = {
    "app_name": "HairVision",
    "hero_title": "Discover Your New Look",
    "hero_subtitle": "Try different hairstyles with AI",
    "hero_cta": "Try Now",
    "quick_actions": ["try_hairstyle", "change_color", "explore", "upload_photo", "creations", "favorites"],
    "section_order": ["hero", "quick_actions", "categories", "trending", "recommended", "recent", "promo"],
    "maintenance_mode": False,
    "maintenance_message": None,
    "min_supported_version": "1.0.0",
    "force_update": False,
    "support_email": "support@hairvision.app",
    "default_language": "en",
    "generation_cost_credits": 1,
    "free_monthly_credits": 5,
}


def current_published(db: Session) -> AppConfig | None:
    return db.execute(
        select(AppConfig).where(AppConfig.status == "published").order_by(desc(AppConfig.version))
    ).scalars().first()


def published_payload(db: Session) -> dict:
    cfg = current_published(db)
    return cfg.payload if cfg else DEFAULT_CONFIG


def publish(db: Session, payload: dict, created_by: str | None) -> AppConfig:
    version = (db.execute(select(func_max_version())).scalar() or 0) + 1
    cfg = AppConfig(version=version, status="published", payload=payload, created_by=created_by, published_at=utcnow())
    db.add(cfg)
    db.flush()
    return cfg


def rollback_to(db: Session, version: int, created_by: str | None) -> AppConfig:
    target = db.query(AppConfig).filter(AppConfig.version == version, AppConfig.status == "published").one_or_none()
    if target is None:
        raise ValueError("version not found")
    return publish(db, target.payload, created_by)


def func_max_version():
    from sqlalchemy import func
    return func.max(AppConfig.version)


def active_banners(db: Session, now) -> list[Banner]:
    q = db.query(Banner).filter(Banner.enabled.is_(True))
    rows = q.order_by(Banner.sort).all()
    active = []
    for b in rows:
        if b.start_at and b.start_at > now:
            continue
        if b.end_at and b.end_at < now:
            continue
        active.append(b)
    return active
