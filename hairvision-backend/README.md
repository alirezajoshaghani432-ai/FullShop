# HairVision Backend — FastAPI · PostgreSQL · Redis · Celery

Production backend for the AI Hairstyle platform: serves the **Android app**, the
**web Admin Dashboard**, and the **AI generation pipeline**. One authoritative
source for accounts, credits, jobs, and CMS content (Master Prompt 04 §9).

## Verified in this repo

`pytest` — **30 tests, all green**, including the Master Prompt 04 acceptance scenarios:

| Test | Scenario |
|---|---|
| auth: register/login/me, dup email 409, weak password 422, wrong pw 401 | — |
| auth: refresh rotation + replay revokes the whole chain | §20 |
| credits: concurrent double-spend race → exactly one winner, balance 0, never negative | **SC 10** |
| credits: idempotent admin adjust (replayed key ignored), ledger after-balances | §13 |
| generation: consent gate 403, create → queued + charged, duplicate key → same job, no second charge | **SC 3-4** |
| generation: insufficient credits → 402 | §13 |
| generation: provider NOT configured → honest failure + full refund + dead-letter row | **SC 9** |
| generation: provider success path → completed + signed result URL | **SC 5-6** |
| generation: leave-and-return polling (state on the backend) | **SC 5** |
| generation: cancel → refund; cancel twice → 409 | — |
| IDOR: other user's job → 403; image signature bound to owner; forged/no signature → 403/422 | **SC 11** |
| catalog: paged/search/filter, admin adds hairstyle → visible in app (soft delete hides) | **SC 1, 7** |
| CMS: publish v1 → v2 → rollback to v1, staff-only, banner schedule | **SC 8** |
| billing: Google Play verify → 501 (pending) — never fakes success | §20 |

Run locally (no Docker needed):

```bash
pip install -r requirements.txt
python -m pytest tests/ -q
uvicorn app.main:app --reload          # http://localhost:8000/docs
```

## Architecture (modular monolith — §11)

```
app/
├── main.py            FastAPI factory + CORS + routers
├── config.py          pydantic-settings (env-driven, no secrets in code)
├── db.py              SQLAlchemy engine (PG prod / SQLite dev) — BEGIN IMMEDIATE recipe
├── models.py          20 normalized tables: UUID PKs, FKs, indexes, soft deletes
├── security.py        PBKDF2-SHA256 passwords, JWT access/refresh + rotation, HMAC presign
├── deps.py            auth guards: current user, staff, roles, IDOR ownership check
├── ratelimit.py       token bucket (Redis-swappable)
├── storage.py         Local (dev) / S3-compatible (prod) behind one interface
├── services/
│   ├── credit_service.py      atomic guarded charges, immutable ledger, idempotency
│   ├── generation_service.py  job state machine: pending→uploading→queued→processing→completed/failed/cancelled
│   ├── ai_provider.py         provider abstraction (NotConfigured fails honestly; HTTP provider ready)
│   ├── recommend_service.py   real-data recommendations (favorites' categories + activity + popularity)
│   └── cms_service.py         versioned remote config (draft/publish/rollback)
├── routers/           auth · catalog · generations · billing · admin · system
├── worker.py          Celery: acks_late, exponential backoff retries, DLQ table (failed_jobs)
└── seed.py            representative catalog subset + admin account
alembic/               migrations (0001 initial)
tests/                 30 acceptance-grade tests
```

## Deployment (§28-29)

```bash
cp .env.example .env                 # fill secrets (JWT_SECRET, POSTGRES_PASSWORD, S3, AI keys)
docker compose build
docker compose run --rm api alembic upgrade head   # migrations
docker compose up -d                 # api :8000 + worker + postgres + redis
curl localhost:8000/health           # {"status":"ok"}
```

- **Scaling (§17):** `docker compose up --scale worker=4` — workers scale horizontally; the API container is stateless → put N replicas behind Nginx/ALB. Connection pooling + Redis caching are in place; add read replicas when analytics load grows.
- **Recovery (§18):** jobs stuck in `queued`/`processing` are re-drivable by re-enqueueing; provider failures refund + dead-letter (`/admin/failed-jobs`); `task_acks_late` re-delivers after worker crashes. DB backups: nightly `pg_dump` cron (see DEPLOY.md); restore = stop api → restore dump → `alembic upgrade head` → start.
- **Monitoring (§28):** `/health` for liveness; wire Prometheus via `prometheus-fastapi-instrumentator` and Sentry via `sentry-sdk[fastapi]` (both drop-in; see DEPLOY.md).
- **Migrations:** change models → `alembic revision --autogenerate -m "..."` → review → `alembic upgrade head` in staging → prod.

## Security notes (§20-21)

- Passwords: PBKDF2-SHA256, 120k iterations, per-user salt.
- Access 15 min / refresh 30 days with rotation + chain revocation on replay.
- Private photos: HMAC-signed URLs bound to the owner; catalog images via signed public URLs.
- Rate limits: auth 6/min, uploads 20/min, default 120/min per client.
- MFA for admins: endpoint reports `pending_configuration` honestly (Phase 5).
- GDPR: `DELETE /account` purges media + soft-deletes account; `GET /privacy/export` exports account data.
