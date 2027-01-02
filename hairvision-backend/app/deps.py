"""Shared FastAPI dependencies: DB session, current user, staff/role guards."""
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .security import JWTError, decode_token

bearer = HTTPBearer(auto_error=False)


def get_current_user(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "authentication required")
    try:
        claims = decode_token(creds.credentials, expected_type="access")
    except JWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid or expired token")
    user = db.get(User, claims["sub"])
    if user is None or user.deleted_at is not None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "account no longer exists")
    if user.status != "active":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "account suspended")
    request.state.user_id = user.id
    return user


def get_optional_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User | None:
    if creds is None:
        return None
    try:
        claims = decode_token(creds.credentials, expected_type="access")
        user = db.get(User, claims["sub"])
        return user if user and user.deleted_at is None and user.status == "active" else None
    except JWTError:
        return None


def require_staff(user: User = Depends(get_current_user)) -> User:
    if not user.is_staff:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "staff access required")
    return user


def require_role(role: str):
    def checker(user: User = Depends(require_staff)) -> User:
        if role not in (user.roles or []) and user.roles != ["*"]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"role '{role}' required")
        return user
    return checker


def require_any(*roles):
    """Granular RBAC: passes when the staff user holds ANY of the named roles.
    Users with the 'super' role (or wildcard) always pass."""
    def checker(user: User = Depends(require_staff)) -> User:
        held = set(user.roles or [])
        if not (held & set(roles)) and "super" not in held and "*" not in held:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"one of roles {list(roles)} required")
        return user
    return checker


def ensure_ownership(user: User, resource_user_id: str):
    """IDOR guard — a user may only touch their own resources."""
    if resource_user_id != user.id and not user.is_staff:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "not your resource")
