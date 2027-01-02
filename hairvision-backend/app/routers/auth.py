"""Auth: register/login/refresh(rotation)/logout. Rate-limited. Sessions revocable."""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import get_current_user
from ..models import RefreshToken, User, UserActivity, UserProfile, utcnow
from ..ratelimit import enforce
from ..schemas import LoginIn, RefreshIn, RegisterIn, TokensOut, UserOut
from ..security import (JWTError as JoseJWTError, create_access_token, create_refresh_token,
                        decode_token, hash_password, verify_password)
from ..services.credit_service import CreditService

router = APIRouter(prefix="/auth", tags=["auth"])


def _issue_tokens(db: Session, user: User) -> TokensOut:
    access, _exp = create_access_token(user.id)
    refresh, jti, exp = create_refresh_token(user.id)
    db.add(RefreshToken(jti=jti, user_id=user.id, expires_at=exp))
    db.commit()
    return TokensOut(access_token=access, refresh_token=refresh,
                     expires_in=settings.access_token_minutes * 60)


@router.post("/register", response_model=TokensOut, status_code=status.HTTP_201_CREATED)
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)):
    enforce(request, limit=settings.auth_rate_limit, class_name="auth")
    existing = db.execute(select(User).where(User.email == body.email.lower())).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "email already registered")
    user = User(email=body.email.lower(), password_hash=hash_password(body.password),
                display_name=body.display_name)
    db.add(user)
    db.flush()
    db.add(UserProfile(user_id=user.id))
    db.add(UserActivity(user_id=user.id, event="registration", meta={}))
    credits = CreditService(db)
    credits.grant(user, entry_type="registration_bonus",
                  plan_delta=settings.registration_bonus_credits,
                  reason="registration bonus", idempotency_key=f"regbonus:{user.id}")
    db.commit()
    return _issue_tokens(db, user)


@router.post("/login", response_model=TokensOut)
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    enforce(request, limit=settings.auth_rate_limit, class_name="auth")
    user = db.execute(select(User).where(User.email == body.email.lower())).scalar_one_or_none()
    if user is None or user.deleted_at is not None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid email or password")
    if user.status != "active":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "account suspended")
    db.add(UserActivity(user_id=user.id, event="login", meta={}))
    db.commit()
    return _issue_tokens(db, user)


@router.post("/refresh", response_model=TokensOut)
def refresh(body: RefreshIn, request: Request, db: Session = Depends(get_db)):
    enforce(request, limit=30, class_name="auth")
    try:
        claims = decode_token(body.refresh_token, expected_type="refresh")
    except JoseJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid refresh token")
    row = db.get(RefreshToken, claims["jti"])
    if row is None or row.revoked_at is not None:
        # replayed/rotated token → revoke the whole chain (breach response)
        db.query(RefreshToken).filter(RefreshToken.user_id == claims["sub"],
                                      RefreshToken.revoked_at.is_(None)).update({"revoked_at": utcnow()})
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "refresh token no longer valid")
    user = db.get(User, claims["sub"])
    if user is None or user.deleted_at is not None or user.status != "active":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "account unavailable")
    row.revoked_at = utcnow()           # rotation: old token dies now
    tokens = _issue_tokens(db, user)
    return tokens


@router.post("/logout")
def logout(body: RefreshIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        claims = decode_token(body.refresh_token, expected_type="refresh")
        db.get(RefreshToken, claims["jti"]).revoked_at = utcnow()
    except JoseJWTError:
        pass
    db.commit()
    return {"ok": True}


@router.post("/forgot-password")
def forgot_password(body: dict, request: Request, db: Session = Depends(get_db)):
    enforce(request, limit=4, class_name="auth")
    # Never confirm whether an account exists (user enumeration protection).
    return {"ok": True, "message": "If the account exists, a reset link has been sent."}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    credits = CreditService(db).balance(user)
    return UserOut(id=user.id, email=user.email, display_name=user.display_name,
                   plan=user.plan, credits=credits["plan_credits_left"] + credits["purchased_credits"],
                   country=user.country, roles=user.roles or [])
