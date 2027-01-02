# DEPLOY — Production Deployment & Operations Guide

Companion to `hairvision-backend/README.md`. Environment separation: **dev → staging → prod** with independent `.env` files, databases, and signing config.

## 1. First deployment (Docker Compose)

```bash
cp .env.example .env
# fill: JWT_SECRET, POSTGRES_PASSWORD, S3_PRESIGN_SECRET, AI_* keys, CORS_ORIGINS
docker compose build
docker compose run --rm api alembic upgrade head    # create/upgrade schema
docker compose up -d                                 # api :8000, worker, db, redis
curl -s localhost:8000/health                        # {"status":"ok"}
```

Verify: `GET /hairstyles` returns the seeded catalog; `POST auth/register` + `POST /generations` flow completes (or fails honestly if `AI_PROVIDER=none`).

## 2. API gateway / TLS

Nginx in front of the API container:

```nginx
server {
    listen 443 ssl http2;
    server_name api.hairvision.app;
    ssl_certificate     /etc/letsencrypt/live/api.hairvision.app/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.hairvision.app/privkey.pem;

    client_max_body_size 10m;                        # matches MAX_UPLOAD_MB
    location / {
        proxy_pass http://api:8000;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
# rate-limit at the edge too: limit_req_zone on /auth/* and /generations/*
```

## 3. Scaling (§17)

- API is stateless → `docker compose up --scale api=3` behind the gateway.
- Workers: `--scale worker=6`; concurrency per box via `--concurrency`. Redis queue depth is the scaling signal.
- PostgreSQL: connection pooling is configured (`pool_size=20`); add a read replica for admin analytics before 100k users.
- CDN in front of `GET /images/*` and catalog images (Cache-Control on public assets; private photos bypass CDN).
- Load-test targets (§19): P95 < 300 ms non-AI endpoints, < 500 ms home feed, < 400 ms search — verify with `k6`/`locust` before opening the API publicly.

## 4. Backups & recovery (§18)

- Nightly: `pg_dump hairvision | zstd > /backups/hv-$(date +%F).zst` (cron) + object-storage versioning (S3 lifecycle).
- Weekly restore drill into a staging DB.
- Recovery: stop api/worker → restore dump → `alembic upgrade head` → start. RPO 24 h / RTO < 1 h on this setup; raise by adding WAL archiving when needed.
- Lost-job recovery: `queued`/`processing` jobs older than 10 min are re-enqueueable; terminal `failed` jobs already refunded (ledger is the truth).

## 5. Monitoring & alerts (§28)

```bash
pip install prometheus-fastapi-instrumentator sentry-sdk[fastapi]
```
- Instrumentator: drop-in `/metrics` for Prometheus → Grafana dashboards (request rate, P95, worker queue length, failed_jobs count).
- Sentry: `sentry_sdk.init(dsn=..., traces_sample_rate=0.1)` in `app/main.py` — release-tagged, PII off.
- Alerts: health check down, 5xx rate > 1%, queue depth > 500, dead-letter growth, disk > 80%.

## 6. CI/CD (§28) — GitHub Actions sketch

```yaml
name: backend
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: {python-version: "3.12"}
      - run: pip install -r requirements.txt pytest ruff
      - run: ruff check app/
      - run: python -m pytest tests/ -q          # 30 scenarios incl. SC 9-11
      - run: alembic upgrade head                 # migration validation on SQLite
  build:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: docker build -t hairvision-api:${{ github.sha }} .
      # push to registry → deploy staging → smoke /health → manual gate → prod
```

Dependency scanning: `pip-audit` in the same job. Rollback = redeploy previous image tag; DB down-migrations only when reversible.

## 7. Environment rules

- `dev`: SQLite + local storage + AI_PROVIDER=none — everything fails honestly, nothing faked.
- `staging`: Postgres/Redis/S3, one test provider key, anonymized data only.
- `prod`: secrets from the secret manager (never committed); production user data never leaves prod.
