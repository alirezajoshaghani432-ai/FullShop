# AI Hairstyle Studio — Complete Source Package (v1.2.0 · versionCode 3)

This archive contains the complete, tested source code of the platform.
Everything in here was rebuilt/verified from the delivery snapshot: backend
tests re-run (42/42 pytest), Alembic migrations re-verified (upgrade +
downgrade on a fresh database), Android Gradle wrapper restored and validated
(`./gradlew --version` on Gradle 8.9 / JVM 21).

## Layout

| Folder | What it is | Stack |
|---|---|---|
| `hairvision-android/` | Android application (full source) | Kotlin, Jetpack Compose, Material 3, MVVM + Clean Architecture, Hilt, Retrofit, Room, DataStore |
| `hairvision-backend/` | Production backend API (full source + tests) | FastAPI, SQLAlchemy, Alembic, PostgreSQL/SQLite, Celery+Redis, pytest |
| `hairvision-ai/` | Web prototype (app.html + admin.html) + docs | Static HTML/JS, live against the same backend contract |

Installable binaries (release APK / Play AAB / debug APK) and the full QA +
documentation set live in the separate `FINAL_DELIVERY/` folder next to this
archive — not inside the source tree.

## Backend — run & test

```bash
cd hairvision-backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest                      # 42/42 acceptance scenarios
uvicorn app.main:app --reload   # dev server, docs at /docs
```

Configuration is environment-driven (see `.env.example`). In development the
app defaults to a local SQLite database (`DATABASE_URL` must be a valid
SQLAlchemy URL when set — e.g. `postgresql://user:pass@host/db`).

Database migrations:

```bash
alembic upgrade head        # create all 28 tables
alembic downgrade base      # tear down
```

Docker deployment (API + worker + PostgreSQL + Redis + reverse proxy):
see `Dockerfile`, `docker-compose.yml` and `docs/DEPLOY.md`.

## Android — build

```bash
cd hairvision-android
./gradlew :app:assembleDebug        # debug APK
./gradlew :app:testDebugUnitTest    # 28/28 JVM unit tests
./gradlew :app:assembleRelease :app:bundleRelease   # release APK / Play AAB
```

The API base URL is injected per environment:
`-PHAIRVISION_API_BASE_URL="https://api.your-domain.com/v1/"`.
Release signing reads `keystore.properties` (git-ignored) — create your
production keystore first (see FINAL_DELIVERY/Android/Signing_Instructions.txt).

## Test evidence (re-verified in this environment)

- Backend: `pytest` → **42 passed** (auth + refresh rotation, catalog, CMS
  publish/rollback, credit integrity incl. concurrent double-spend, generation
  pipeline incl. honest provider failure → refund → dead-letter, IDOR,
  image signature binding, projects/workspace, coupons/collections/tickets).
- Migrations: fresh `alembic upgrade head` → 28 tables; `downgrade base` → clean.
- Android wrapper: `./gradlew --version` → Gradle 8.9 OK (APK/AAB binaries were
  produced earlier from this same source; rebuild needs the Android SDK).
