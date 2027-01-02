"""SQLAlchemy engine/session — one database URL, PostgreSQL in prod."""
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings


class Base(DeclarativeBase):
    pass


def _engine_kwargs(url: str) -> dict:
    if url.startswith("sqlite"):
        # Busy-wait on locks so dev/tests serialize writes correctly.
        return {"connect_args": {"check_same_thread": False, "timeout": 20}}
    return {"pool_size": 20, "max_overflow": 10, "pool_pre_ping": True}


engine = create_engine(settings.database_url, **_engine_kwargs(settings.database_url))

if settings.database_url.startswith("sqlite"):
    # Official pysqlite recipe: disable the driver's implicit BEGIN and open every
    # transaction with BEGIN IMMEDIATE — writers serialize, no lost updates.
    @event.listens_for(engine, "connect")
    def _sqlite_autocommit(dbapi_conn, _record):
        dbapi_conn.isolation_level = None

    @event.listens_for(engine, "begin")
    def _sqlite_begin_immediate(conn):
        conn.exec_driver_sql("BEGIN IMMEDIATE")

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    """FastAPI dependency — one transaction-scoped session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
