"""HairVision API — FastAPI application factory. Modular monolith: every
service lives behind a router and can be split out later without client impact."""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .routers import admin, admin_extras, auth, billing, catalog, extras, generations, projects, system


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Schema is ensured by Alembic migrations (prod) or create_all (dev/tests).
    if settings.env in ("dev", "test"):
        from .db import Base, SessionLocal, engine
        from . import models  # noqa: F401 — register tables
        from .seed import seed
        Base.metadata.create_all(bind=engine)
        with SessionLocal() as db:
            seed(db)   # dev self-provisioning: catalog subset + admin bootstrap
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    docs_url="/docs",
    openapi_url="/openapi.json",
    lifespan=lifespan,
)

_origins = settings.cors_origin_list
# "*" → dev/open mode (no credentials); production pins exact origins with credentials on.
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins or ["*"],
    allow_credentials=(_origins != ["*"]),
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(catalog.router)
app.include_router(generations.router)
app.include_router(billing.router)
app.include_router(admin.router)
app.include_router(system.router)
app.include_router(projects.router)
app.include_router(extras.router)
app.include_router(admin_extras.router)


@app.get("/")
def root():
    return {"service": "hairvision-api", "docs": "/docs", "health": "/health"}
