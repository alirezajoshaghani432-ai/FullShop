"""Recommendations built from REAL user data (favorites, recent generations,
preferred categories) blended with global popularity — never random hardcoding."""
from sqlalchemy import desc, func
from sqlalchemy.orm import Session

from ..models import Favorite, GenerationJob, Hairstyle, Upload


def recommended(db: Session, user, limit: int = 12) -> list[Hairstyle]:
    base = db.query(Hairstyle).filter(
        Hairstyle.enabled.is_(True), Hairstyle.deleted_at.is_(None)
    )
    liked_ids: list[str] = []
    recent_style_ids: list[str] = []
    fav_categories: list[str] = []

    if user is not None:
        liked_ids = [f.hairstyle_id for f in
                     db.query(Favorite).filter(Favorite.user_id == user.id).all()]
        recent_style_ids = [j.hairstyle_id for j in
                            db.query(GenerationJob)
                            .filter(GenerationJob.user_id == user.id)
                            .order_by(desc(GenerationJob.created_at)).limit(10).all()]
        fav_rows = base.filter(Hairstyle.id.in_(liked_ids or ["-"])).all()
        fav_categories = [s.category_id for s in fav_rows if s.category_id]

    scores: dict[str, float] = {}

    def bump(ids: list[str], weight: float):
        for hid in ids:
            scores[hid] = scores.get(hid, 0.0) + weight

    bump(liked_ids, 0.0)                    # favorites themselves are shown elsewhere
    bump(recent_style_ids, 0.0)             # already-seen — deprioritize below
    for style in db.query(Hairstyle).filter(Hairstyle.category_id.in_(fav_categories or ["-"])).limit(30):
        scores[style.id] = scores.get(style.id, 0.0) + 3.0   # same category as favorites
    for style in base.order_by(desc(Hairstyle.popularity)).limit(40):
        scores[style.id] = scores.get(style.id, 0.0) + style.popularity / 100.0
    for sid in recent_style_ids:            # seen recently → push down
        scores[sid] = scores.get(sid, 0.0) - 2.5

    ordered = sorted(scores.items(), key=lambda kv: -kv[1])
    result: list[Hairstyle] = []
    seen: set[str] = set(liked_ids) | set(recent_style_ids)
    for hid, _score in ordered:
        if hid in seen:
            continue
        style = db.get(Hairstyle, hid)
        if style and style.enabled and style.deleted_at is None:
            result.append(style)
            seen.add(hid)
        if len(result) >= limit:
            break
    return result


def trending(db: Session, limit: int = 12) -> list[Hairstyle]:
    return db.query(Hairstyle).filter(
        Hairstyle.enabled.is_(True), Hairstyle.deleted_at.is_(None)
    ).order_by(desc(Hairstyle.popularity)).limit(limit).all()


def counts(db: Session) -> int:
    return db.query(func.count(Hairstyle.id)).scalar() or 0
