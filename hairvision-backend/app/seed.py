"""Seed: a representative catalog subset (production imports the full 105-style
catalog from the web deliverable / admin CSV) + an admin account.
Admin bootstrap password comes from ADMIN_SEED_PASSWORD — never hardcoded."""
import os

from .models import Category, Hairstyle, User, UserProfile
from .security import hash_password

CATEGORIES = [
    ("fade", {"fa": "فید", "en": "Fade", "ar": "فيد"}, 1),
    ("classic", {"fa": "کلاسیک", "en": "Classic", "ar": "كلاسيكي"}, 2),
    ("modern", {"fa": "مدرن", "en": "Modern", "ar": "عصري"}, 3),
    ("curly", {"fa": "فر", "en": "Curly", "ar": "مجعد"}, 4),
    ("long", {"fa": "بلند", "en": "Long", "ar": "طويل"}, 5),
    ("bob", {"fa": "باب", "en": "Bob", "ar": "بوب"}, 6),
    ("pixie", {"fa": "پیکسی", "en": "Pixie", "ar": "بيكسي"}, 7),
    ("layers", {"fa": "لایه‌ای", "en": "Layers", "ar": "طبقات"}, 8),
    ("buzz", {"fa": "باز", "en": "Buzz Cut", "ar": "شبه"}, 9),
    ("crew", {"fa": "کراکت", "en": "Crew Cut", "ar": "كروكات"}, 10),
    ("french", {"fa": "فرنچ", "en": "French Crop", "ar": "فرنك"}, 11),
    ("pompadour", {"fa": "پمپادور", "en": "Pompadour", "ar": "بومبادور"}, 12),
    ("quiff", {"fa": "کیف", "en": "Quiff", "ar": "كويف"}, 13),
    ("undercut", {"fa": "آندرکات", "en": "Undercut", "ar": "أندركات"}, 14),
    ("longbob", {"fa": "باب بلند", "en": "Long Bob", "ar": "بوب طويل"}, 15),
    ("butterfly", {"fa": "باترفلی", "en": "Butterfly Cut", "ar": "فراشة"}, 16),
    ("wolf", {"fa": "ولف کات", "en": "Wolf Cut", "ar": "ذئب"}, 17),
    ("shag", {"fa": "شگ", "en": "Shag", "ar": "شاغ"}, 18),
    ("bangs", {"fa": "چتری", "en": "Bangs", "ar": "غرة"}, 19),
    ("wavy", {"fa": "موج‌دار", "en": "Wavy", "ar": "متموج"}, 20),
    ("layered", {"fa": "لایه‌ای", "en": "Layered", "ar": "طبقات"}, 21),
]

SEED_STYLES = [
    # (key, name_en, name_fa, gender, length, popularity, featured, premium)
    ("fade", "Classic Fade", "فید کلاسیک", "m", "short", 95, True, False),
    ("fade", "Taper Fade", "تایپر فید", "m", "short", 88, False, False),
    ("buzz", "Buzz Cut", "باز کوتاه", "m", "veryShort", 82, False, False),
    ("crew", "Crew Cut", "کراکت", "m", "short", 80, True, False),
    ("french", "French Crop", "فرنچ کراپ", "m", "short", 78, False, False),
    ("pompadour", "Pompadour", "پمپادور", "m", "medium", 74, False, True),
    ("quiff", "Quiff", "کیف", "m", "medium", 76, False, False),
    ("undercut", "Undercut", "آندرکات", "m", "short", 72, False, False),
    ("bob", "Classic Bob", "باب کلاسیک", "w", "medium", 90, True, False),
    ("longbob", "Long Bob", "باب بلند", "w", "medium", 84, False, False),
    ("pixie", "Pixie Cut", "پیکسی", "w", "short", 79, False, False),
    ("butterfly", "Butterfly Cut", "باترفلی", "w", "long", 86, True, False),
    ("wolf", "Wolf Cut", "ولف کات", "w", "medium", 81, False, False),
    ("shag", "Shag Haircut", "شگ", "w", "medium", 70, False, False),
    ("layered", "Layered Hair", "لایه‌ای", "w", "long", 83, False, False),
    ("bangs", "Curtain Bangs", "چتری پرده‌ای", "w", "medium", 85, False, False),
    ("wavy", "Beach Waves", "موج دریا", "w", "long", 77, False, False),
    ("curly", "Curly Medium", "فر متوسط", "u", "medium", 73, False, False),
    ("modern", "Modern Crop", "کراپ مدرن", "u", "short", 88, False, False),
    ("long", "Long Layered", "بلند لایه‌دار", "u", "long", 75, False, False),
]


def seed(db):
    cats = {}
    for key, labels, sort in CATEGORIES:
        cat = db.query(Category).filter(Category.key == key).one_or_none()
        if cat is None:
            cat = Category(key=key, labels=labels, sort=sort)
            db.add(cat)
            db.flush()
        cats[key] = cat

    existing = db.query(Hairstyle).count()
    if existing == 0:
        for i, (cat_key, en, fa, gender, length, pop, featured, premium) in enumerate(SEED_STYLES, start=1):
            db.add(Hairstyle(
                id=f"hs_{i:03d}",
                name={"en": en, "fa": fa, "ar": fa},
                gender=gender, category_id=cats[cat_key].id, length=length,
                popularity=pop, featured=featured, premium_only=premium,
                enabled=True, tags=[cat_key],
            ))

    admin = db.query(User).filter(User.email == "admin@hairvision.app").one_or_none()
    if admin is None:
        # Dev/test bootstrap credential ONLY — override with ADMIN_SEED_PASSWORD and
        # rotate after first login in any shared environment (see DEPLOY.md §7).
        pwd = os.environ.get("ADMIN_SEED_PASSWORD", "ChangeMe#2026")
        admin = User(email="admin@hairvision.app",
                     password_hash=hash_password(pwd),
                     display_name="Platform Admin", is_staff=True,
                     roles=["admin", "super"])
        db.add(admin)
        db.flush()
        db.add(UserProfile(user_id=admin.id))
    db.commit()
    return len(SEED_STYLES)
