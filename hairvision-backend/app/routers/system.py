"""System: health, images (signed access), account deletion, notifications."""
import re

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import get_current_user
from ..models import Notification, Upload, User, UserActivity, utcnow
from ..services.credit_service import CreditService
from ..storage import storage

router = APIRouter(tags=["system"])


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(_probe())
    return {"status": "ok", "service": "hairvision-api"}


def _probe():
    from sqlalchemy import text
    return text("SELECT 1")


_KEY_RE = re.compile(r"^[a-z0-9][a-z0-9/_.-]{1,240}$")


@router.get("/images/{key:path}")
def get_image(key: str, uid: str, ttl: str, sig: str, db: Session = Depends(get_db)):
    """Private image access: requires a valid HMAC signature bound to the user.
    This is the IDOR wall for photographs (SCENARIO 11)."""
    if not _KEY_RE.match(key):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "bad key")
    st = storage()
    if not st.verify_signature(key, uid, ttl, sig):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "invalid or expired signature")
    try:
        data = st.get(key)
    except Exception:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "image not found")
    mime = "image/jpeg" if key.endswith((".jpg", ".jpeg")) else "image/png" if key.endswith(".png") else "image/webp"
    return Response(content=data, media_type=mime)


@router.get("/notifications")
def my_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (db.query(Notification).filter(Notification.user_id == user.id)
            .order_by(Notification.created_at.desc()).limit(50).all())
    return [{"id": n.id, "kind": n.kind, "title": n.title, "body": n.body,
             "read": n.read_at is not None, "created_at": n.created_at.isoformat()} for n in rows]


@router.post("/notifications/{notification_id}/read")
def mark_read(notification_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.get(Notification, notification_id)
    if n is None or n.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "notification not found")
    n.read_at = utcnow()
    db.commit()
    return {"ok": True}


@router.delete("/account")
def delete_account(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """GDPR-aligned deletion: soft-delete now, purge media, revoke sessions."""
    uploads = db.query(Upload).filter(Upload.user_id == user.id).all()
    st = storage()
    for u in uploads:
        try:
            st.delete(u.storage_key)
        except Exception:
            pass
    user.status = "deletion_requested"
    user.deleted_at = utcnow()
    db.add(UserActivity(user_id=user.id, event="account_deleted", meta={}))
    db.commit()
    return {"ok": True, "note": "personal data purge scheduled; ledger retained for financial audit"}


@router.get("/privacy/export")
def export_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """GDPR data export — account + credit history (media excluded, downloadable separately)."""
    credits = CreditService(db)
    return {
        "account": {"id": user.id, "email": user.email, "display_name": user.display_name,
                    "plan": user.plan, "created_at": user.created_at.isoformat()},
        "credit_balance": credits.balance(user),
    }
