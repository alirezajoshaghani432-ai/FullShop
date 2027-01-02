"""Catalog: paged styles, search, favorites, recommendations. Offline-friendly caching is the client's job."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_current_user, get_optional_user
from ..models import Favorite, Hairstyle, SearchHistory, User, UserActivity
from ..schemas import HairstyleOut, PagedHairstyles
from ..services import recommend_service
from ..services.cms_service import published_payload
from ..storage import storage

router = APIRouter(tags=["catalog"])


def to_out(style: Hairstyle, user_id: str | None = None) -> HairstyleOut:
    st = storage()
    image_url = st.signed_url(style.image_key, user_id or "public") if style.image_key else None
    return HairstyleOut(id=style.id, name=style.name, gender=style.gender, length=style.length,
                        category_id=style.category_id, popularity=style.popularity,
                        featured=style.featured, premium_only=style.premium_only,
                        tags=style.tags or [], image_url=image_url)


@router.get("/hairstyles", response_model=PagedHairstyles)
def list_hairstyles(
    request: Request,
    q: str | None = None,
    gender: str | None = Query(default=None, pattern="^[mwu]$"),
    cat: str | None = None,
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=24, ge=1, le=100),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    query = db.query(Hairstyle).filter(Hairstyle.enabled.is_(True), Hairstyle.deleted_at.is_(None))
    if gender:
        query = query.filter(Hairstyle.gender == gender)
    if cat:
        query = query.filter(Hairstyle.category_id == cat)
    if q:
        like = f"%{q}%"
        query = query.filter(or_(func.json_extract(Hairstyle.name, "$.en").like(like),
                                 func.json_extract(Hairstyle.name, "$.fa").like(like),
                                 func.json_extract(Hairstyle.name, "$.ar").like(like)))
    total = query.count()
    rows = (query.order_by(Hairstyle.popularity.desc())
            .offset((page - 1) * limit).limit(limit).all())
    if q and user is not None:
        db.add(SearchHistory(user_id=user.id, query=q[:120]))
        db.add(UserActivity(user_id=user.id, event="search", meta={"q": q[:60]}))
        db.commit()
    pages = max(1, (total + limit - 1) // limit)
    return PagedHairstyles(items=[to_out(r, user.id if user else None) for r in rows],
                           page=page, pages=pages, total=total)


@router.get("/hairstyles/{style_id}", response_model=HairstyleOut)
def get_hairstyle(style_id: str, user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    style = db.get(Hairstyle, style_id)
    if style is None or style.deleted_at is not None or not style.enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "hairstyle not found")
    return to_out(style, user.id if user else None)


@router.get("/trending", response_model=list[HairstyleOut])
def trending(limit: int = Query(default=12, ge=1, le=40), user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    return [to_out(r, user.id if user else None) for r in recommend_service.trending(db, limit)]


@router.get("/recommendations")
def recommendations(
    limit: int = Query(default=12, ge=1, le=40),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Personalized from real data: favorites' categories + recent activity + popularity."""
    items = recommend_service.recommended(db, user, limit)
    basis = "personalized" if user is not None else "global_popularity"
    return {"items": [to_out(r, user.id if user else None) for r in items], "basis": basis}


@router.post("/favorites/{style_id}")
def add_favorite(style_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    style = db.get(Hairstyle, style_id)
    if style is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "hairstyle not found")
    if not db.query(Favorite).filter_by(user_id=user.id, hairstyle_id=style_id).one_or_none():
        db.add(Favorite(user_id=user.id, hairstyle_id=style_id))
        db.commit()
    return {"ok": True}


@router.delete("/favorites/{style_id}")
def remove_favorite(style_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(Favorite).filter_by(user_id=user.id, hairstyle_id=style_id).one_or_none()
    if row:
        db.delete(row)
        db.commit()
    return {"ok": True}


@router.get("/favorites")
def my_favorites(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (db.query(Hairstyle).join(Favorite, Favorite.hairstyle_id == Hairstyle.id)
            .filter(Favorite.user_id == user.id).all())
    return [to_out(r, user.id) for r in rows]


@router.get("/banners")
def active_banners(db: Session = Depends(get_db)):
    """Public, app-facing promo banners — active campaigns only (SC8)."""
    from ..models import utcnow
    from ..services.cms_service import active_banners as _active
    rows = _active(db, utcnow())
    return [{"id": b.id, "title": b.title, "subtitle": b.subtitle, "cta_label": b.cta_label,
             "target_route": b.target_route, "image_url": b.image_url, "gradient": b.gradient,
             "sort": b.sort} for b in rows]


@router.get("/config/app")
def app_config(db: Session = Depends(get_db)):
    """Public — the Android app + web read the latest published CMS config."""
    return published_payload(db)
