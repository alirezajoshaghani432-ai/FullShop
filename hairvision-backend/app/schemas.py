"""Pydantic v2 API schemas — request validation and response shapes."""
from pydantic import BaseModel, EmailStr, Field, field_validator


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=1, max_length=120)

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if not any(c.isdigit() for c in v) or not any(c.isalpha() for c in v):
            raise ValueError("password needs letters and digits")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class RefreshIn(BaseModel):
    refresh_token: str


class TokensOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class UserOut(BaseModel):
    id: str
    email: str
    display_name: str
    plan: str
    credits: int
    country: str | None = None
    roles: list[str] = []


class HairstyleOut(BaseModel):
    id: str
    name: dict
    gender: str
    length: str
    category_id: str | None = None
    popularity: int
    featured: bool
    premium_only: bool
    tags: list[str] = []
    image_url: str | None = None


class PagedHairstyles(BaseModel):
    items: list[HairstyleOut]
    page: int
    pages: int
    total: int


class UploadOut(BaseModel):
    id: str
    storage_key: str
    image_url: str
    mime: str
    size_bytes: int


class GenerationIn(BaseModel):
    hairstyle_id: str
    hair_color_id: str | None = None
    idempotency_key: str | None = Field(default=None, max_length=64)
    consent_granted: bool = False


class GenerationJobOut(BaseModel):
    id: str
    status: str
    hairstyle_id: str
    hair_color_id: str | None
    result_image_url: str | None
    credits_spent: int
    attempts: int
    error: str | None
    created_at: str
    finished_at: str | None


class CreditBalanceOut(BaseModel):
    plan_credits_left: int
    purchased_credits: int
    monthly_quota: int


class LedgerOut(BaseModel):
    id: str
    entry_type: str
    plan_delta: int
    purchased_delta: int
    balance_plan_after: int
    balance_purchased_after: int
    reason: str
    created_at: str


class PlanOut(BaseModel):
    code: str
    name: str
    monthly_price_micros: int
    currency: str
    monthly_credits: int
    features: list[str] = []
    play_product_id: str | None = None


class HairstyleIn(BaseModel):
    name: dict
    gender: str = Field(pattern="^[mwu]$")
    length: str = Field(pattern="^(veryShort|short|medium|long)$")
    category_id: str | None = None
    popularity: int = Field(default=50, ge=0, le=100)
    featured: bool = False
    premium_only: bool = False
    enabled: bool = True
    tags: list[str] = []


class BannerIn(BaseModel):
    title: dict
    subtitle: dict | None = None
    cta_label: dict | None = None
    target_route: str | None = None
    image_url: str | None = None
    gradient: str | None = None
    enabled: bool = True
    sort: int = 0
    start_at: str | None = None
    end_at: str | None = None


class ConfigIn(BaseModel):
    payload: dict


class NotificationOut(BaseModel):
    id: str
    kind: str
    title: dict
    body: dict | None
    read: bool
    created_at: str


class RecommendationOut(BaseModel):
    items: list[HairstyleOut]
    basis: str
